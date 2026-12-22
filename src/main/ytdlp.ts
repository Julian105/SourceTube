import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'
import { isChannelId } from '../shared/channel'
import { extraArgsProblem, splitArgs } from '../shared/extraArgs'
import type { Settings } from '../shared/settings'
import type { ChannelPage, ChannelSummary, ChannelTab, CommentSort, PlaylistPage, VideoComment, VideoDetails, VideoSummary } from '../shared/types'
import type { Connection } from './network/connection'
import {
  commentArgs, isBotCheck, LIST_ARGS, networkArgs, parseChannel, parseComments, parseDetails, parseListed, readableError
} from './ytdlpFormat'

const PAGE_SIZE = 20
const CHANNEL_PAGE_SIZE = 30
const PLAYLIST_PAGE_SIZE = 100
/** YouTube's own code for "only channels". It has to arrive there encoded twice. */
const ONLY_CHANNELS = 'EgIQAg%253D%253D'
const CACHE_MS = 10 * 60 * 1000
/** YouTube turns many Tor addresses away, so try a few before giving up. */
const TOR_ATTEMPTS = 5

export interface YtdlpProcess {
  done: Promise<void>
  kill(): void
}

class YtdlpError extends Error {
  constructor(message: string, readonly botCheck: boolean) {
    super(message)
  }
}

export class Ytdlp {
  private running = new Set<ChildProcess>()
  private cache = new Map<string, { at: number; value: Promise<unknown> }>()

  constructor(private connection: Connection, private settings: () => Settings) {}

  /** Runs yt-dlp, calling onLine for each line of output. */
  run(args: string[], onLine: (line: string) => void): YtdlpProcess {
    let child: ChildProcess | null = null
    let killed = false
    const attempt = async (left: number): Promise<void> => {
      this.connection.assertUsable()
      const network = ['--proxy', this.connection.proxyUrl(randomBytes(8).toString('hex')), ...networkArgs(this.settings())]
      try {
        await this.spawn([...network, ...args], onLine, (started) => (child = started))
      } catch (error) {
        const retry = error instanceof YtdlpError && error.botCheck && this.connection.status().mode === 'tor'
        if (!retry || killed) throw error
        if (left <= 1) throw new Error(`YouTube refused ${TOR_ATTEMPTS} different Tor addresses. Trying again later may work.`)
        await attempt(left - 1)
      }
    }
    return {
      done: attempt(TOR_ATTEMPTS),
      kill: () => {
        killed = true
        if (child) killGroup(child)
      }
    }
  }

  search(query: string, page: number): Promise<VideoSummary[]> {
    return this.cached(`search:${page}:${query}`, async () => {
      const end = page * PAGE_SIZE
      const json = await this.output([
        ...LIST_ARGS, '-I', `${end - PAGE_SIZE + 1}:${end}`, '--', `ytsearch${end}:${query}`
      ])
      return (JSON.parse(json).entries ?? []).filter(Boolean).map(parseListed)
    })
  }

  searchChannels(query: string, page: number): Promise<ChannelSummary[]> {
    return this.cached(`channels:${page}:${query}`, async () => {
      const entries = await this.list(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=${ONLY_CHANNELS}`, page, PAGE_SIZE)
      return ((entries.entries ?? []) as Record<string, unknown>[]).filter((entry) => isChannelId(entry?.id)).map(parseChannel)
    })
  }

  playlist(id: string, page: number): Promise<PlaylistPage> {
    return this.cached(`playlist:${id}:${page}`, async () => {
      const data = await this.list(`https://www.youtube.com/playlist?list=${id}`, page, PLAYLIST_PAGE_SIZE)
      const entries = ((data.entries ?? []) as Record<string, unknown>[]).filter(Boolean)
      const total = typeof data.playlist_count === 'number' ? data.playlist_count : null
      return {
        title: data.title ?? 'Playlist', channel: data.channel ?? '', channelId: data.channel_id ?? '', total,
        videos: entries.filter((entry) => !/^\[(Private|Deleted) video\]$/.test(String(entry.title))).map(parseListed),
        more: total === null ? entries.length === PLAYLIST_PAGE_SIZE : total > page * PLAYLIST_PAGE_SIZE
      }
    })
  }

  /** The 100 newest videos of a channel, with Shorts and streams. YouTube keeps them in a playlist named after the channel. */
  async uploads(channelId: string): Promise<VideoSummary[]> {
    return (await this.playlist(channelId.replace(/^UC/, 'UU'), 1)).videos
  }

  /** One page of a list on YouTube, without looking at each video. */
  private async list(url: string, page: number, size: number): Promise<Record<string, any>> {
    return JSON.parse(await this.output([...LIST_ARGS, '-I', `${(page - 1) * size + 1}:${page * size}`, '--', url]))
  }

  channel(ref: string, tab: ChannelTab, page: number): Promise<ChannelPage> {
    return this.cached(`channel:${ref}:${tab}:${page}`, async () => {
      const path = ref.startsWith('@') ? encodeURIComponent(ref) : `channel/${ref}`
      let data: Record<string, any>
      try {
        data = await this.list(`https://www.youtube.com/${path}/${tab}`, page, CHANNEL_PAGE_SIZE)
      } catch (error) {
        // Many channels have no Shorts or streams, which yt-dlp reports as an error.
        if (!/does not have a \w+ tab/i.test(String(error))) throw error
        data = {}
      }
      const id: string = data.channel_id ?? (ref.startsWith('@') ? '' : ref)
      const name: string = data.channel ?? data.uploader ?? ''
      const videos = ((data.entries ?? []) as Record<string, unknown>[]).filter(Boolean)
        .map((entry) => parseListed({ ...entry, channel: name, channel_id: id }))
      return { id, name, description: data.description ?? '', videos, more: videos.length === CHANNEL_PAGE_SIZE }
    })
  }

  details(id: string): Promise<VideoDetails> {
    return this.cached(`details:${id}`, async () =>
      parseDetails(
        // Upcoming videos have no formats yet, but still have a page worth showing.
        JSON.parse(await this.output([
          '-J', '--no-playlist', '--ignore-no-formats-error', '--', `https://www.youtube.com/watch?v=${id}`
        ]))
      )
    )
  }

  comments(id: string, sort: CommentSort, limit: number, replies: boolean): Promise<VideoComment[]> {
    return this.cached(`comments:${id}:${sort}:${limit}:${replies}`, async () =>
      parseComments(JSON.parse(await this.output(commentArgs(id, sort, limit, replies))))
    )
  }

  /** Needs no network, so it works while the connection is blocked. */
  async version(): Promise<string> {
    let version = ''
    await this.spawn(['--version'], (line) => (version += line), () => {})
    return version
  }

  /** Read when a download starts, so correcting a mistake also helps downloads that are already waiting. */
  extraArgs(): string[] {
    return splitArgs(this.settings().extraArgs) ?? []
  }

  /** Lets yt-dlp read the arguments without giving it anything to download. */
  async checkExtraArgs(line: string): Promise<string | null> {
    const problem = extraArgsProblem(line)
    if (problem || !line.trim()) return problem
    try {
      await this.spawn(splitArgs(line)!, () => {}, () => {})
      return null
    } catch (error) {
      const { message } = error as Error
      return /provide at least one URL/i.test(message) ? null : `yt-dlp does not accept this: ${message}`
    }
  }

  killAll(): void {
    this.running.forEach(killGroup)
  }

  private async output(args: string[]): Promise<string> {
    const lines: string[] = []
    await this.run(args, (line) => lines.push(line)).done
    return lines.join('\n')
  }

  private spawn(args: string[], onLine: (line: string) => void, onStart: (child: ChildProcess) => void): Promise<void> {
    // detached gives it its own process group, so cancelling also stops ffmpeg.
    const child = spawn('yt-dlp', ['--ignore-config', '--no-warnings', ...args], {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
    })
    this.running.add(child)
    onStart(child)
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-20_000)
    })
    createInterface({ input: child.stdout }).on('line', onLine)
    return new Promise<void>((resolve, reject) => {
      child.on('error', (error: NodeJS.ErrnoException) => {
        this.running.delete(child)
        reject(new Error(error.code === 'ENOENT' ? 'yt-dlp is not installed.' : error.message))
      })
      child.on('close', (code) => {
        this.running.delete(child)
        if (code === 0) resolve()
        else reject(new YtdlpError(readableError(stderr), isBotCheck(stderr)))
      })
    })
  }

  private cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as Promise<T>
    const value = load()
    this.cache.set(key, { at: Date.now(), value })
    value.catch(() => this.cache.delete(key))
    if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value!)
    return value
  }
}

function killGroup(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    // Already gone.
  }
}
