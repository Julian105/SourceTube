import type { Page } from './store/navigation'

const PAGES: Record<Page['name'], string> = {
  subscriptions: 'Subscriptions', search: 'Search', downloads: 'Downloads', library: 'Library', playlists: 'Playlists',
  history: 'History', settings: 'Settings', video: 'Video', channel: 'Channel', playlist: 'Playlist'
}

/** What the window is called in the taskbar. found: a name that the page learned only after it was opened. */
export function windowTitle(page: Page, found: string, query: string): string {
  let name = found
  if (!name && page.name === 'video') name = page.video.title
  if (!name && page.name === 'channel') name = page.title
  if (!name && page.name === 'search' && query) name = `Search: ${query}`
  return `${name || PAGES[page.name]} - SourceTube`
}
