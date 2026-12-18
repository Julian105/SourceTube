import { reactive } from 'vue'
import type { VideoSummary } from '../../../shared/types'
import { plain } from './state'

export type Page =
  | { name: 'subscriptions' | 'search' | 'downloads' | 'library' | 'history' | 'settings' }
  | { name: 'video'; video: VideoSummary }
  /** ref: channel ID or @handle. */
  | { name: 'channel'; ref: string; title: string }

export const nav = reactive({
  page: { name: 'search' } as Page,
  history: [] as Page[]
})

export function go(page: Page): void {
  if (JSON.stringify(page) === JSON.stringify(nav.page)) return
  nav.history.push(nav.page)
  nav.page = page
}

export function back(): void {
  const previous = nav.history.pop()
  if (previous) nav.page = previous
}

export const openVideo = (video: VideoSummary): void => go({ name: 'video', video: plain(video) })
export const openChannel = (ref: string, title = ''): void => go({ name: 'channel', ref, title })
