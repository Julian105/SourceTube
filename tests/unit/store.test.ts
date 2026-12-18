import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import { download, init, nav, saveSettings, showMoreFeed, store, subs, updateChannel } from '../../src/renderer/src/store'
import { useVideo } from '../../src/renderer/src/useVideo'

let calls: [string, ...unknown[]][]
let events: Record<string, (data: unknown) => void>
let windowEvents: Record<string, () => void>
let answers: Record<string, unknown>
const dataset: Record<string, string> = {}

beforeEach(() => {
  calls = []
  events = {}
  windowEvents = {}
  answers = { library: [], subscriptions: [], feed: [], downloads: [], getSettings: { theme: 'light' }, connectionStatus: { up: true }, subscriptionStatus: {} }
  const api = new Proxy({}, {
    get: (_, name: string) => name === 'on'
      ? (event: string, callback: (data: unknown) => void) => (events[event] = callback)
      : async (...args: unknown[]) => {
          structuredClone(args) // Electron copies like this, and throws for Vue's reactive objects.
          calls.push([name, ...args])
          return answers[name]
        }
  })
  vi.stubGlobal('window', { api, addEventListener: (name: string, callback: () => void) => (windowEvents[name] = callback) })
  vi.stubGlobal('document', { documentElement: { dataset } })
  Object.assign(nav, { page: { name: 'search' }, history: [] })
  Object.assign(subs, { channels: [], videos: [], shorts: [], limits: { videos: 60, shorts: 60 } })
  Object.assign(store, { library: [], downloads: [], settings: null })
})
afterEach(() => vi.unstubAllGlobals())

describe('interface data', () => {
  it('starts with the search, or with the subscriptions if there are any', async () => {
    await init()
    expect(nav.page.name).toBe('search')
    expect(dataset.theme).toBe('light')
    answers.subscriptions = [{ id: 'UC1' }]
    await init()
    expect(nav.page.name).toBe('subscriptions')
  })
  it('does not pull you away if you already went somewhere', async () => {
    answers.subscriptions = [{ id: 'UC1' }]
    const starting = init()
    nav.page = { name: 'settings' }
    await starting
    expect(nav.page.name).toBe('settings')
  })
  it('follows messages from the backend, and looks again when the window gets the focus', async () => {
    await init()
    events.downloads!([{ video: { id: 'a' } }])
    events.connection!({ up: false })
    expect(store.downloads).toHaveLength(1)
    expect(store.connection).toEqual({ up: false })
    answers.library = [{ id: 'b' }]
    windowEvents.focus!()
    await vi.waitUntil(() => store.library.length === 1)
    answers.feed = [{ id: 'c' }]
    events.feed!(null)
    await vi.waitUntil(() => subs.videos.length === 1)
  })
  it('sends plain copies to the backend', async () => {
    answers.setSettings = { theme: 'dark' }
    await saveSettings(reactive({ theme: 'dark' }) as never)
    await nextTick()
    expect(store.settings).toEqual({ theme: 'dark' })
    await download(reactive({ id: 'a', nested: { x: 1 } }) as never, reactive({ quality: '480' }) as never)
    await updateChannel('UC1', reactive({ auto: true }) as never)
    expect(calls).toContainEqual(['startDownload', { id: 'a', nested: { x: 1 } }, { quality: '480' }])
    expect(calls).toContainEqual(['updateSubscription', 'UC1', { auto: true }])
  })
  it('shows more of one kind without touching the other', async () => {
    await showMoreFeed('shorts')
    expect(calls).toContainEqual(['feed', 'videos', 60])
    expect(calls).toContainEqual(['feed', 'shorts', 120])
  })
  it('knows whether a video is saved, downloading or neither', () => {
    store.library = [{ id: 'a', missing: false }, { id: 'gone', missing: true }] as never
    store.downloads = [{ video: { id: 'gone' }, status: 'queued' }] as never
    const state = (id: string): unknown[] => [useVideo(() => id).saved.value?.id, useVideo(() => id).current.value?.status]
    expect([state('a'), state('gone'), state('x')]).toEqual([['a', undefined], [undefined, 'queued'], [undefined, undefined]])
  })
})
