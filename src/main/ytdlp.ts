import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { VideoDetails, VideoSummary } from '../shared/types'
import { ytdlpArgs } from './connection'
import { parseDetails, parseSummary, readableError } from './ytdlpFormat'

const PAGE_SIZE = 20
const CACHE_MS = 10 * 60 * 1000
const running = new Set<ChildProcess>()

export interface YtdlpProcess {
  done: Promise<void>
  kill(): void
}

/** Runs yt-dlp without a shell, calling onLine for each line of output. */
export function runYtdlp(args: string[], onLine: (line: string) => void): YtdlpProcess {
  // detached gives it its own process group, so cancelling also stops ffmpeg.
  const child = spawn('yt-dlp', ['--ignore-config', '--no-warnings', ...ytdlpArgs(), ...args], {
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
  })
  running.add(child)
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-20_000)
  })
  createInterface({ input: child.stdout }).on('line', onLine)
  const done = new Promise<void>((resolve, reject) => {
    child.on('error', (error: NodeJS.ErrnoException) => {
      running.delete(child)
      reject(new Error(error.code === 'ENOENT' ? 'yt-dlp is not installed.' : error.message))
    })
    child.on('close', (code) => {
      running.delete(child)
      if (code === 0) resolve()
      else reject(new Error(readableError(stderr)))
    })
  })
  return { done, kill: () => killGroup(child) }
}

function killGroup(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    // Already gone.
  }
}

export const killAll = (): void => running.forEach(killGroup)

async function output(args: string[]): Promise<string> {
  const lines: string[] = []
  await runYtdlp(args, (line) => lines.push(line)).done
  return lines.join('\n')
}

const cache = new Map<string, { at: number; value: Promise<unknown> }>()

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as Promise<T>
  const value = load()
  cache.set(key, { at: Date.now(), value })
  value.catch(() => cache.delete(key))
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  return value
}

export function search(query: string, page: number): Promise<VideoSummary[]> {
  return cached(`search:${page}:${query}`, async () => {
    const end = page * PAGE_SIZE
    const json = await output([
      '--flat-playlist', '-J', '-I', `${end - PAGE_SIZE + 1}:${end}`, '--', `ytsearch${end}:${query}`
    ])
    return (JSON.parse(json).entries ?? []).filter(Boolean).map(parseSummary)
  })
}

export function details(id: string): Promise<VideoDetails> {
  return cached(`details:${id}`, async () =>
    parseDetails(
      // Upcoming videos have no formats yet, but still have a page worth showing.
      JSON.parse(await output(['-J', '--no-playlist', '--ignore-no-formats-error', '--', `https://www.youtube.com/watch?v=${id}`]))
    )
  )
}

export const version = (): Promise<string> => output(['--version'])
