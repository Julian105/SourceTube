import type { Settings } from '../shared/settings'
import type { LibraryVideo } from '../shared/types'

interface CleanFeedOptions {
  settings(): Pick<Settings, 'feedDownloads' | 'feedDelete'>
  /** Videos that were downloaded for being among the newest of the feed, and no longer are. */
  droppedOut(count: number): string[]
  video(id: string): LibraryVideo | null
  remove(id: string): Promise<void>
  /** For example because it is in a playlist. */
  isNeeded(id: string): boolean
}

/** Deletes automatic downloads that newer videos have pushed out of the newest of the feed, if you switched that on. */
export class CleanFeed {
  constructor(private o: CleanFeedOptions) {}

  async run(): Promise<void> {
    const { feedDownloads, feedDelete } = this.o.settings()
    if (!feedDownloads || !feedDelete) return
    for (const id of this.o.droppedOut(feedDownloads)) {
      const video = this.o.video(id)
      // Not automatic: you deleted it, and then downloaded it again yourself.
      if (!video?.auto || video.missing || this.o.isNeeded(id)) continue
      await this.o.remove(id).catch((error: unknown) => console.error(error)) // Tried again after the next check.
    }
  }
}
