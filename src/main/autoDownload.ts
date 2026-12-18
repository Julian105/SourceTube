import { downloadOptions, type DownloadOptions, type Settings } from '../shared/settings'
import type { ChannelOptions, FolderCheck, ImportResult, VideoDetails, VideoSummary } from '../shared/types'
import type { ChannelStore } from './channelStore'

/** Only a few at a time, so that free space is checked again before each further one. */
const MAX_WAITING = 3
const TRY_AGAIN_AFTER = 30 * 60_000
const MAX_FAILURES = 3
const PERMANENT = /private|members|join this channel|removed|unavailable|not available|terminated|confirm your age|age-restricted/i
/** YouTube words its rate limit like a missing video. */
const TEMPORARY = /bot check|try again|limit/i

interface AutoDownloadOptions {
  store: Pick<ChannelStore, 'candidates' | 'decide' | 'get'>
  settings(): Settings
  queue: { add(video: VideoSummary, options: DownloadOptions, auto?: boolean): void; has(id: string): boolean; unfinished(): number }
  inLibrary(id: string): boolean
  details(id: string): Promise<VideoDetails>
  /** Regular videos of a channel, newest first, with their lengths. */
  newest(channelId: string): Promise<VideoSummary[]>
  checkFolder(folder: string): Promise<FolderCheck>
  online(): boolean
  onHold(reason: string | null): void
}

/** Downloads new videos of channels that have this switched on. */
export class AutoDownload {
  private running = false
  private again = false
  /** Live streams and videos that could not be looked up, and when to look again. */
  private postponed = new Map<string, number>()

  constructor(private o: AutoDownloadOptions) {}

  /** Safe to call at any time, as often as you like. */
  async run(): Promise<void> {
    if (this.running) {
      this.again = true
      return
    }
    this.running = true
    try {
      do {
        this.again = false
        await this.pass()
      } while (this.again)
    } finally {
      this.running = false
    }
  }

  /** Asked for by hand, so it also fetches videos that are old, or that were deleted before. */
  async downloadLatest(channelId: string, count: number): Promise<ImportResult> {
    const channel = this.o.store.get(channelId)
    const options = channel?.auto ? channel : null // Otherwise its settings are not visible on the page.
    const limit = (options?.maxMinutes || Infinity) * 60
    const videos = (await this.o.newest(channelId))
      .filter((video) => !video.live && (video.duration ?? 0) <= limit)
      .slice(0, count)
    const wanted = videos.filter((video) => !this.o.inLibrary(video.id) && !this.o.queue.has(video.id))
    const settings = this.o.settings()
    for (const video of wanted) {
      this.o.store.decide(video.id, 'queued')
      this.o.queue.add(video, options ? withChannelOptions(settings, options) : downloadOptions(settings))
    }
    return { added: wanted.length, known: videos.length - wanted.length }
  }

  private async pass(): Promise<void> {
    let hold: string | null = null
    let failures = 0
    for (const { video, options } of this.o.store.candidates()) {
      if (this.o.inLibrary(video.id) || this.o.queue.has(video.id) || (video.short && options.skipShorts)) {
        this.o.store.decide(video.id, 'skipped')
        continue
      }
      if ((this.postponed.get(video.id) ?? 0) > Date.now()) continue
      if (!this.o.online() || failures >= MAX_FAILURES || this.o.queue.unfinished() >= MAX_WAITING) break
      const settings = this.o.settings()
      hold = await this.noSpace(settings)
      if (hold) break

      let details: VideoDetails
      try {
        details = await this.o.details(video.id)
        failures = 0
      } catch (error) {
        if (PERMANENT.test(String(error)) && !TEMPORARY.test(String(error))) this.o.store.decide(video.id, 'skipped')
        else {
          failures++
          this.postpone(video.id)
        }
        continue
      }
      if (details.live) this.postpone(video.id) // Wait until the stream has ended.
      else if (options.maxMinutes && (details.duration ?? 0) > options.maxMinutes * 60) this.o.store.decide(video.id, 'skipped')
      else {
        this.o.store.decide(video.id, 'queued')
        this.o.queue.add(details, withChannelOptions(settings, options), true)
      }
    }
    this.o.onHold(hold)
  }

  private postpone(id: string): void {
    this.postponed.set(id, Date.now() + TRY_AGAIN_AFTER)
  }

  private async noSpace(settings: Settings): Promise<string | null> {
    const folder = await this.o.checkFolder(settings.folder)
    if (!folder.ok) return `Automatic downloads are waiting. ${folder.message ?? 'The download folder cannot be used.'}`
    return folder.freeBytes !== null && folder.freeBytes < settings.keepFreeGb * 1e9
      ? `Automatic downloads are waiting: less than ${settings.keepFreeGb} GB is free. Delete some videos to continue.`
      : null
  }
}

const withChannelOptions = (settings: Settings, { quality, videoFormat }: ChannelOptions): DownloadOptions =>
  downloadOptions({
    ...settings, quality: quality ?? settings.quality, videoFormat: videoFormat ?? settings.videoFormat
  })
