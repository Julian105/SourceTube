import { ref, watchEffect } from 'vue'
import type { Settings } from '../../../shared/settings'
import { resolveTheme } from '../theme'
import { windowTitle } from '../windowTitle'
import { go, listenForBackAndForward, nav } from './navigation'
import { search } from './search'
import { plain, store } from './state'
import { refreshSubscriptions, subs } from './subscriptions'

export * from './navigation'
export * from './open'
export * from './search'
export * from './state'
export * from './subscriptions'

export async function refreshLibrary(): Promise<void> {
  store.library = await window.api.library()
}

export async function refreshPlaylists(): Promise<void> {
  store.playlists = await window.api.playlists()
}

export async function init(): Promise<void> {
  window.api.on('downloads', (downloads) => (store.downloads = downloads))
  window.api.on('library', () => void refreshLibrary())
  window.api.on('playlists', () => void refreshPlaylists())
  window.api.on('move', (state) => (store.move = state))
  window.api.on('connection', (status) => (store.connection = status))
  window.api.on('subscriptions', (status) => (subs.status = status))
  window.api.on('channelPictures', (pictures) => (subs.pictures = pictures))
  window.api.on('feed', () => {
    void refreshSubscriptions()
    void refreshLibrary() // Says which videos came from the feed.
  })
  window.api.on('settings', (settings) => void applySettings(settings))
  let asked = false
  window.api.on('show', (shown) => {
    asked = true
    // Only shown, never downloaded: you did not click it here.
    go(typeof shown === 'string' ? { name: shown } : shown ? { name: 'video', video: shown } : { name: 'subscriptions' })
  })
  listenForBackAndForward(window)
  // Notices files that were moved or deleted outside the app.
  window.addEventListener('focus', () => void refreshLibrary())
  const system = window.matchMedia('(prefers-color-scheme: dark)')
  const systemDark = ref(system.matches)
  system.addEventListener('change', () => (systemDark.value = system.matches))
  watchEffect(() => (document.documentElement.dataset.theme = resolveTheme(store.settings?.theme, systemDark.value)))
  watchEffect(() => document.documentElement.style.setProperty('--video-width', `${store.settings?.videoSize ?? 220}px`))
  watchEffect(() => (document.title = windowTitle(nav.page, nav.found, search.query)))
  store.settings = await window.api.getSettings()
  store.connection = await window.api.connectionStatus()
  store.downloads = await window.api.downloads()
  subs.pictures = await window.api.channelPictures()
  subs.status = await window.api.subscriptionStatus()
  await Promise.all([refreshLibrary(), refreshSubscriptions(), refreshPlaylists()])
  // Start where the new videos are, once there is something to show.
  if (!asked && subs.channels.length && nav.page.name === 'search' && !nav.history.length) nav.page = { name: 'subscriptions' }
}

async function applySettings(settings: Settings): Promise<void> {
  const { feedSize } = store.settings ?? {}
  store.settings = settings
  if (settings.feedSize === feedSize) return
  Object.assign(subs.pages, { videos: 1, shorts: 1 })
  await refreshSubscriptions()
}
export const saveSettings = async (patch: Partial<Settings>): Promise<void> => applySettings(await window.api.setSettings(plain(patch)))
