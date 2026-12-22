import type { VideoSummary } from '../shared/types'
import type { ChannelStore } from './channelStore'

/** After a channel where something was still missing, such as a live stream that has not ended. */
const TRY_AGAIN_AFTER = 60 * 60_000
/** After several channels in a row failed: YouTube cannot be reached, or refuses. */
const REST = 15 * 60_000
const MAX_FAILURES = 3
/** For showing the first ones while others are still on their way. */
const REPORT_EVERY = 5
/** YouTube may list a new video a little late. An older one that is not listed was removed or made private. */
const LISTED_WITHIN = 24 * 3600_000

interface LengthsOptions {
  store: Pick<ChannelStore, 'withoutLength' | 'saveLengths'>
  /** The newest uploads of a channel, with their lengths. */
  uploads(channelId: string): Promise<VideoSummary[]>
  online(): boolean
  onChange(): void
  /** Milliseconds between two channels, so that YouTube does not take this for an attack. */
  pause?: number
}

/** Finds out how long the videos in the feed are, which YouTube's feeds do not say. Asks once per channel with new videos. */
export class Lengths {
  private waitUntil = new Map<string, number>()
  private restUntil = 0
  private running = false

  constructor(private o: LengthsOptions) {}

  /** Safe to call at any time, as often as you like. */
  async run(now = Date.now): Promise<void> {
    if (this.running) return
    this.running = true
    let failures = 0
    let unreported = 0
    try {
      for (let id = this.next(now()); id; id = this.next(now())) {
        this.waitUntil.set(id, now() + TRY_AGAIN_AFTER) // Only matters if something is still missing afterwards.
        try {
          this.save(id, await this.o.uploads(id), now())
          failures = 0
          if (++unreported === REPORT_EVERY) {
            unreported = 0
            this.o.onChange()
          }
        } catch {
          if (++failures === MAX_FAILURES) this.restUntil = now() + REST
        }
        await new Promise((resolve) => setTimeout(resolve, this.o.pause ?? 1000))
      }
    } finally {
      this.running = false
      if (unreported) this.o.onChange()
    }
  }

  private next(now: number): string | undefined {
    if (!this.o.online() || now < this.restUntil) return undefined
    return [...this.o.store.withoutLength().keys()].find((id) => (this.waitUntil.get(id) ?? 0) <= now)
  }

  private save(channelId: string, uploads: VideoSummary[], now: number): void {
    const listed = new Map(uploads.map((video) => [video.id, video]))
    const lengths = new Map<string, number | null>()
    for (const { id, published } of this.o.store.withoutLength().get(channelId) ?? []) {
      const video = listed.get(id)
      if (video && !video.live && video.duration !== null) lengths.set(id, video.duration)
      else if (!video && now - published > LISTED_WITHIN) lengths.set(id, null)
    }
    this.o.store.saveLengths(lengths)
  }
}
