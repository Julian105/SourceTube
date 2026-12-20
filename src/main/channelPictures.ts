import { mkdirSync, readdirSync, statSync } from 'node:fs'
import { rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isChannelId } from '../shared/channel'
import type { Fetch } from './feeds'

const REFRESH_AFTER = 30 * 24 * 3600_000
/** After a channel that has none, or whose page cannot be read. */
const TRY_AGAIN_AFTER = 24 * 3600_000
/** After YouTube could not be reached, or refused. */
const REST = 15 * 60_000
const PICTURE = /<meta property="og:image" content="(https:\/\/[\w.-]+\.(?:ggpht|googleusercontent)\.com\/[^"]+)"/

interface ChannelPicturesOptions {
  folder: string
  fetch: Fetch
  /** The IDs of the subscribed channels. */
  channels(): string[]
  /** Whether they are switched on. */
  wanted(): boolean
  online(): boolean
  onChange(pictures: Record<string, string>): void
  /** Milliseconds between two channels, so that YouTube does not take this for an attack. */
  pause?: number
}

/** Keeps the pictures of subscribed channels on disk. Fetches nothing unless they are switched on. */
export class ChannelPictures {
  /** When each one was saved. */
  private saved = new Map<string, number>()
  private failed = new Map<string, number>()
  private restUntil = 0
  private running = false

  constructor(private o: ChannelPicturesOptions) {
    mkdirSync(o.folder, { recursive: true })
    for (const file of readdirSync(o.folder)) {
      const id = file.replace(/\.jpg$/, '')
      if (isChannelId(id)) this.saved.set(id, statSync(join(o.folder, file)).mtimeMs)
    }
  }

  path(id: string): string {
    return join(this.o.folder, `${id}.jpg`)
  }

  /** Addresses for the interface. They change along with the picture, so that a new one is shown at once. */
  list(): Record<string, string> {
    return Object.fromEntries([...this.saved].map(([id, time]) => [id, `media://channel/${id}?${Math.floor(time)}`]))
  }

  /** Fetches what is missing or old, one after another. Safe to call at any time, as often as you like. */
  async run(now = Date.now): Promise<void> {
    if (this.running || !this.o.wanted()) return
    this.running = true
    try {
      await this.forgetOthers()
      for (let id = this.next(now()); id; id = this.next(now())) {
        try {
          await this.save(id, now())
        } catch (error) {
          if (error instanceof NotReached) this.restUntil = now() + REST
          else this.failed.set(id, now())
        }
        await new Promise((resolve) => setTimeout(resolve, this.o.pause ?? 1000))
      }
    } finally {
      this.running = false
    }
  }

  private next(now: number): string | undefined {
    if (!this.o.wanted() || !this.o.online() || now < this.restUntil) return undefined
    const due = this.o.channels().filter((id) =>
      now - (this.saved.get(id) ?? -Infinity) >= REFRESH_AFTER && now - (this.failed.get(id) ?? -Infinity) >= TRY_AGAIN_AFTER)
    return due.find((id) => !this.saved.has(id)) ?? due[0]
  }

  private async save(id: string, now: number): Promise<void> {
    const page = await (await this.request(`https://www.youtube.com/channel/${id}?hl=en`)).text()
    const url = PICTURE.exec(page)?.[1]
    if (!url) throw new Error('This channel has no picture.')
    const picture = await this.request(url.replace(/=s\d+/, '=s240'))
    // Only complete files get their final name.
    const part = `${this.path(id)}.part`
    await writeFile(part, Buffer.from(await picture.arrayBuffer()))
    await rename(part, this.path(id))
    this.saved.set(id, now)
    this.o.onChange(this.list())
  }

  private async request(url: string): Promise<Response> {
    const response = await this.o.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(30_000) })
      .catch(() => { throw new NotReached() })
    if (response.status === 429 || response.status >= 500) throw new NotReached()
    if (!response.ok) throw new Error(`Error ${response.status}`)
    return response
  }

  /** Channels you no longer subscribe to. */
  private async forgetOthers(): Promise<void> {
    const channels = new Set(this.o.channels())
    for (const id of [...this.saved.keys()].filter((id) => !channels.has(id))) {
      await rm(this.path(id), { force: true })
      this.saved.delete(id)
    }
  }
}

class NotReached extends Error {}
