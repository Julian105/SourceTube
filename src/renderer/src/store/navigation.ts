import { reactive } from 'vue'
import type { VideoSummary } from '../../../shared/types'

export type Page =
  | { name: 'subscriptions' | 'search' | 'downloads' | 'library' | 'playlists' | 'history' | 'settings' }
  | { name: 'video'; video: VideoSummary }
  /** ref: channel ID or @handle. */
  | { name: 'channel'; ref: string; title: string }
  /** A playlist on YouTube. */
  | { name: 'playlist'; id: string }

export const nav = reactive({
  page: { name: 'search' } as Page,
  history: [] as Page[],
  /** The name of what is open, if only the page itself could find it out. */
  found: ''
})

export function go(page: Page): void {
  if (JSON.stringify(page) === JSON.stringify(nav.page)) return
  nav.history.push(nav.page)
  nav.page = page
  nav.found = ''
}

export function back(): void {
  const previous = nav.history.pop()
  if (!previous) return
  nav.page = previous
  nav.found = ''
}

/** For pages: shows this in the name of the window. */
export const showName = (name: string | undefined): void => void (nav.found = name ?? '')

export const openChannel = (ref: string, title = ''): void => go({ name: 'channel', ref, title })
