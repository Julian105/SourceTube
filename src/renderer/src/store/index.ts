import { watchEffect } from 'vue'
import type { DownloadOptions, Settings } from '../../../shared/settings'
import type { VideoSummary } from '../../../shared/types'
import { nav } from './navigation'
import { plain, store } from './state'
import { refreshSubscriptions, subs } from './subscriptions'

export * from './navigation'
export * from './search'
export * from './state'
export * from './subscriptions'

export async function refreshLibrary(): Promise<void> {
  store.library = await window.api.library()
}

export async function init(): Promise<void> {
  window.api.on('downloads', (downloads) => (store.downloads = downloads))
  window.api.on('library', () => void refreshLibrary())
  window.api.on('move', (state) => (store.move = state))
  window.api.on('connection', (status) => (store.connection = status))
  window.api.on('subscriptions', (status) => (subs.status = status))
  window.api.on('feed', () => void refreshSubscriptions())
  // Notices files that were moved or deleted outside the app.
  window.addEventListener('focus', () => void refreshLibrary())
  watchEffect(() => (document.documentElement.dataset.theme = store.settings?.theme ?? 'dark'))
  store.settings = await window.api.getSettings()
  store.connection = await window.api.connectionStatus()
  store.downloads = await window.api.downloads()
  subs.status = await window.api.subscriptionStatus()
  await Promise.all([refreshLibrary(), refreshSubscriptions()])
  // Start where the new videos are, once there is something to show.
  if (subs.channels.length && nav.page.name === 'search' && !nav.history.length) nav.page = { name: 'subscriptions' }
}

export const download = (video: VideoSummary, overrides?: Partial<DownloadOptions>): Promise<void> =>
  window.api.startDownload(plain(video), overrides ? plain(overrides) : undefined)

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  store.settings = await window.api.setSettings(plain(patch))
}
