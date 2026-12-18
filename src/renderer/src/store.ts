import { computed, reactive, toRaw, watchEffect } from 'vue'
import type { DownloadOptions, Settings } from '../../shared/settings'
import type { ConnectionStatus, DownloadState, LibraryVideo, VideoSummary } from '../../shared/types'
import { videoIdFromUrl } from '../../shared/videoId'

export type Page = { name: 'search' } | { name: 'downloads' } | { name: 'settings' } | { name: 'video'; video: VideoSummary }

export const store = reactive({
  page: { name: 'search' } as Page,
  history: [] as Page[],
  settings: null as Settings | null,
  connection: null as ConnectionStatus | null,
  downloads: [] as DownloadState[],
  library: [] as LibraryVideo[],
  query: '',
  results: [] as VideoSummary[],
  resultsPage: 0,
  searching: false,
  moreResults: false,
  searchError: ''
})

export const libraryById = computed(() => new Map(store.library.map((video) => [video.id, video])))
export const downloadById = computed(() => new Map(store.downloads.map((item) => [item.video.id, item])))

/** Electron wraps errors from the main process in a technical prefix. */
export const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(toRaw(value))) as T

export async function init(): Promise<void> {
  const refreshLibrary = async (): Promise<void> => {
    store.library = await window.api.library()
  }
  window.api.on('downloads', (downloads) => (store.downloads = downloads))
  window.api.on('library', () => void refreshLibrary())
  window.api.on('connection', (status) => (store.connection = status))
  // Notices files that were moved or deleted outside the app.
  window.addEventListener('focus', () => void refreshLibrary())
  watchEffect(() => (document.documentElement.dataset.theme = store.settings?.theme ?? 'dark'))
  store.settings = await window.api.getSettings()
  store.connection = await window.api.connectionStatus()
  store.downloads = await window.api.downloads()
  await refreshLibrary()
}

export function go(page: Page): void {
  if (page.name === store.page.name && page.name !== 'video') return
  store.history.push(store.page)
  store.page = page
}

export function back(): void {
  const previous = store.history.pop()
  if (previous) store.page = previous
}

export const openVideo = (video: VideoSummary): void => go({ name: 'video', video: plain(video) })

let searchNumber = 0

export async function runSearch(text: string): Promise<void> {
  const query = text.trim()
  if (!query) return
  const id = videoIdFromUrl(query)
  if (id) {
    openVideo({
      id, title: '', channel: '', duration: null, viewCount: null, live: false,
      thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`
    })
    return
  }
  go({ name: 'search' })
  store.query = query
  store.results = []
  store.resultsPage = 0
  await loadMore()
}

export async function loadMore(): Promise<void> {
  const number = ++searchNumber
  const page = store.resultsPage + 1
  store.searching = true
  store.searchError = ''
  try {
    const found = await window.api.search(store.query, page)
    if (number !== searchNumber) return // A newer search has started.
    const known = new Set(store.results.map((video) => video.id))
    store.results.push(...found.filter((video) => !known.has(video.id)))
    store.resultsPage = page
    store.moreResults = found.length > 0 && page < 10
  } catch (error) {
    if (number === searchNumber) store.searchError = errorText(error)
  } finally {
    if (number === searchNumber) store.searching = false
  }
}

export const download = (video: VideoSummary, overrides?: Partial<DownloadOptions>): Promise<void> =>
  window.api.startDownload(plain(video), overrides ? plain(overrides) : undefined)

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  store.settings = await window.api.setSettings(plain(patch))
}
