import type { Settings } from '../shared/settings'
import type { LibraryVideo } from '../shared/types'

const DAY = 24 * 3600_000

interface CleanUnwatchedOptions {
  settings(): Pick<Settings, 'deleteUnwatchedDays' | 'deleteUnwatchedSince'>
  videos(): LibraryVideo[]
  remove(id: string): Promise<void>
  /** For example because it is in a playlist. */
  isNeeded(id: string): boolean
}

/** Deletes automatic downloads that you have not watched to the end within some days, if you switched that on. */
export class CleanUnwatched {
  constructor(private o: CleanUnwatchedOptions) {}

  async run(now = Date.now()): Promise<void> {
    const { deleteUnwatchedDays: days, deleteUnwatchedSince: since } = this.o.settings()
    // Counted from when it was switched on, so that this never deletes anything at once.
    if (!days || now - since < days * DAY) return
    for (const { id, auto, watched, watchedAt, downloadedAt, missing } of this.o.videos()) {
      if (!auto || watched || missing || this.o.isNeeded(id)) continue
      // Someone who has started it gets the full time again.
      if (now - Math.max(downloadedAt, watchedAt ?? 0) < days * DAY) continue
      await this.o.remove(id).catch((error: unknown) => console.error(error)) // Tried again next time.
    }
  }
}
