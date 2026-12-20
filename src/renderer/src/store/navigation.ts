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
  /** Pages you went back from, the next one at the end. */
  ahead: [] as Page[],
  /** The name of what is open, if only the page itself could find it out. */
  found: ''
})

export function go(page: Page): void {
  if (JSON.stringify(page) === JSON.stringify(nav.page)) return
  nav.history.push(nav.page)
  nav.ahead = []
  show(page)
}

export const back = (): void => step(nav.history, nav.ahead)
export const forward = (): void => step(nav.ahead, nav.history)

function step(from: Page[], to: Page[]): void {
  const page = from.pop()
  if (!page) return
  to.push(nav.page)
  show(page)
}

function show(page: Page): void {
  nav.page = page
  nav.found = ''
}

/** The side buttons of a mouse, and Alt with an arrow key, as in a browser. */
export function listenForBackAndForward(target: Pick<Window, 'addEventListener'>): void {
  const on = (event: Event, isBack: boolean, isForward: boolean): void => {
    if (!isBack && !isForward) return
    event.preventDefault()
    if (isBack) back()
    else forward()
  }
  target.addEventListener('mouseup', (event) => on(event, event.button === 3, event.button === 4))
  target.addEventListener('keydown', (event) => {
    const alt = event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey
    on(event, alt && event.key === 'ArrowLeft', alt && event.key === 'ArrowRight')
  })
}

/** For pages: shows this in the name of the window. */
export const showName = (name: string | undefined): void => void (nav.found = name ?? '')

export const openChannel = (ref: string, title = ''): void => go({ name: 'channel', ref, title })
