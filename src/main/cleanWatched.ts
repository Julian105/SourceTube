import type { Settings } from '../shared/settings'
import type { LibraryVideo } from '../shared/types'

const DAY = 24 * 3600_000

interface CleanWatchedOptions {
  settings(): Pick<Settings, 'deleteWatchedDays' | 'deleteWatchedSince'>
  videos(): LibraryVideo[]
  remove(id: string): Promise<void>
  /** For example because it is in a playlist. */
  isNeeded(id: string): boolean
}

/** Deletes videos some days after you watched them to the end, if you switched that on. */
export class CleanWatched {
  constructor(private o: CleanWatchedOptions) {}

  async run(now = Date.now()): Promise<void> {
    const { deleteWatchedDays: days, deleteWatchedSince: since } = this.o.settings()
    // Counted from when it was switched on, so that this never deletes anything at once.
    if (!days || now - since < days * DAY) return
    for (const { id, watched, watchedAt, missing } of this.o.videos()) {
      if (!watched || !watchedAt || missing || now - watchedAt < days * DAY || this.o.isNeeded(id)) continue
      await this.o.remove(id).catch((error: unknown) => console.error(error)) // Tried again next time.
    }
  }
}
