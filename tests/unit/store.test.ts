import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import { openElsewhere, chooseGroup, download, downloadAll, downloadFromList, feedLimit, go, groupNames, init, nav, openVideo, refreshSubscriptions, saveSettings, showMoreFeed, starting, store, subs, updateChannel } from '../../src/renderer/src/store'
import { useVideo } from '../../src/renderer/src/useVideo'

let calls: [string, ...unknown[]][]
let events: Record<string, (data: unknown) => void>
let windowEvents: Record<string, () => void>
let answers: Record<string, unknown>
const dataset: Record<string, string> = {}
const styles: Record<string, string> = {}
let systemDark: { matches: boolean; change(): void }

beforeEach(() => {
  calls = []
  events = {}
  windowEvents = {}
  answers = { playlists: [], library: [], subscriptions: [], feed: [], downloads: [], getSettings: { theme: 'light' }, connectionStatus: { up: true }, channelPictures: { UC1: 'media://channel/UC1?1' }, subscriptionStatus: {} }
  let listener = (): void => {}
  systemDark = { matches: true, change: () => listener() }
  const matchMedia = (): object => ({ get matches() { return systemDark.matches }, addEventListener: (_: string, callback: () => void) => (listener = callback) })
  const api = new Proxy({}, {
    get: (_, name: string) => name === 'on'
      ? (event: string, callback: (data: unknown) => void) => (events[event] = callback)
      : async (...args: unknown[]) => {
          structuredClone(args) // Electron copies like this, and throws for Vue's reactive objects.
          calls.push([name, ...args])
          return answers[name]
        }
  })
  vi.stubGlobal('window', { api, matchMedia, addEventListener: (name: string, callback: () => void) => (windowEvents[name] = callback) })
  vi.stubGlobal('document', { documentElement: { dataset, style: { setProperty: (name: string, value: string) => (styles[name] = value) } } })
  Object.assign(nav, { page: { name: 'search' }, history: [] })
  Object.assign(subs, { channels: [], videos: [], shorts: [], group: '', pages: { videos: 1, shorts: 1 } })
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
  it('knows the pictures of channels, also ones that are fetched later', async () => {
    await init()
    expect(subs.pictures).toEqual({ UC1: 'media://channel/UC1?1' })
    events.channelPictures!({ UC2: 'media://channel/UC2?1' })
    expect(subs.pictures).toEqual({ UC2: 'media://channel/UC2?1' })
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
    store.settings = { feedSize: 60 } as never
    await showMoreFeed('shorts')
    expect(calls).toContainEqual(['feed', 'videos', 60])
    expect(calls).toContainEqual(['feed', 'shorts', 120])
  })
  it('shows as many videos as chosen, at once and from the start', async () => {
    store.settings = { feedSize: 60 } as never
    await showMoreFeed('videos')
    answers.setSettings = { feedSize: 12 }
    calls = []
    await saveSettings({ feedSize: 12 })
    expect(calls).toContainEqual(['feed', 'videos', 12])
    expect(feedLimit('videos')).toBe(12)
    calls = []
    answers.setSettings = { feedSize: 12, quality: '480' }
    await saveSettings({ quality: '480' })
    expect(calls.map(([name]) => name)).toEqual(['setSettings'])
  })
  it('names the window after what is open', async () => {
    await init()
    go({ name: 'library' })
    await vi.waitUntil(() => (document.title as string).startsWith('Library'))
  })
  it('takes over settings that were changed in another window', async () => {
    await init()
    answers.feed = [{ id: 'c' }]
    events.settings!({ theme: 'nord', feedSize: 12 })
    expect(dataset.theme).not.toBe('nord')
    await vi.waitUntil(() => subs.videos.length === 1)
    expect(dataset.theme).toBe('nord')
  })
  it('shows videos in the chosen size, and follows a change at once', async () => {
    answers.getSettings = { videoSize: 300 }
    await init()
    expect(styles['--video-width']).toBe('300px')
    events.settings!({ videoSize: 520 })
    await nextTick()
    expect(styles['--video-width']).toBe('520px')
  })
  it('shows one group of channels, and everything again once that group is gone', async () => {
    store.settings = { feedSize: 60 } as never
    answers.subscriptions = [{ id: 'UC1', groups: ['News', 'Art'] }, { id: 'UC2', groups: ['Art'] }]
    await chooseGroup('Art')
    expect(groupNames.value).toEqual(['Art', 'News'])
    expect(calls).toContainEqual(['feed', 'videos', 60, 'Art'])
    answers.subscriptions = [{ id: 'UC1', groups: ['News'] }]
    calls = []
    await refreshSubscriptions()
    expect(subs.group).toBe('')
    expect(calls.at(-1)).toEqual(['feed', 'shorts', 60])
  })
  it('follows the light or dark mode of the system while running', async () => {
    answers.getSettings = { theme: 'system' }
    await init()
    expect(dataset.theme).toBe('dark')
    systemDark.matches = false
    systemDark.change()
    await nextTick()
    expect(dataset.theme).toBe('light')
  })
  it('opens what a notification is about, without downloading it', async () => {
    await init()
    store.settings = { downloadOnOpen: true } as never
    events.show!({ id: 'a' })
    expect(nav.page).toEqual({ name: 'video', video: { id: 'a' } })
    events.show!(null)
    expect(nav.page).toEqual({ name: 'subscriptions' })
    expect(calls.map(([name]) => name)).not.toContain('startDownload')
  })
  it('opens pages and videos in another window on a middle click, without downloading them there', async () => {
    await init()
    store.settings = { downloadOnOpen: true } as never
    const click = (button: number) => {
      const event = { button, prevented: false, preventDefault() { this.prevented = true }, stopPropagation() {} }
      return event as unknown as MouseEvent & { prevented: boolean }
    }
    const video = reactive({ id: 'a', title: 'T' })
    calls = []
    openElsewhere(click(0), 'library')
    openElsewhere(click(2), video as never)
    expect(calls).toEqual([])
    const middle = click(1)
    openElsewhere(middle, 'library')
    openElsewhere(click(1), video as never)
    expect(middle.prevented).toBe(true)
    expect(calls).toEqual([['newWindow', 'library'], ['newWindow', { id: 'a', title: 'T' }]])
    expect(nav.page).toEqual({ name: 'search' }) // This window stays where it was.
    events.show!('library') // What the new window then hears.
    expect(nav.page).toEqual({ name: 'library' })
    events.show!({ id: 'a' })
    expect(nav.page).toEqual({ name: 'video', video: { id: 'a' } })
    expect(calls.map(([name]) => name)).not.toContain('startDownload')
  })
  it('stays on the search if the window was opened for it', async () => {
    answers.subscriptions = [{ id: 'UC1', groups: [] }]
    const starting = init()
    events.show!('search') // Arrives while the window is still loading its data.
    await starting
    expect(nav.page).toEqual({ name: 'search' })
  })
  it('knows whether a video is saved, downloading or neither', () => {
    store.library = [{ id: 'a', missing: false }, { id: 'gone', missing: true }] as never
    store.downloads = [{ video: { id: 'gone' }, status: 'queued' }] as never
    const state = (id: string): unknown[] => [useVideo(() => id).saved.value?.id, useVideo(() => id).current.value?.status]
    expect([state('a'), state('gone'), state('x')]).toEqual([['a', undefined], [undefined, 'queued'], [undefined, undefined]])
  })
})

describe('downloading several', () => {
  it('takes them in order, without live ones and ones that are here or on their way', async () => {
    store.library = [{ id: 'saved', missing: false }, { id: 'gone', missing: true }] as never
    store.downloads = [{ video: { id: 'queued' } }] as never
    await downloadAll(['b', 'saved', 'gone', 'queued', 'a', 'live'].map((id) => ({ id, live: id === 'live' })) as never)
    expect(calls.map(([, video]) => (video as { id: string }).id)).toEqual(['b', 'gone', 'a'])
  })
})

describe('downloading from the menu of a video', () => {
  const started = (): unknown[] => calls.filter(([name]) => name === 'startDownload').map(([, found]) => found)

  it('starts at once, and stays on the page', async () => {
    await downloadFromList({ id: 'a', duration: 60, live: false } as never)
    expect(calls).toEqual([['startDownload', { id: 'a', duration: 60, live: false }, undefined]])
    expect(nav.page.name).toBe('search')
  })
  it('looks up videos without a length, and refuses live streams', async () => {
    answers.details = { id: 'a', duration: 60, live: false }
    const busy = downloadFromList({ id: 'a', duration: null, live: false } as never)
    expect(starting.has('a')).toBe(true)
    await downloadFromList({ id: 'a', duration: null, live: false } as never) // Clicked twice.
    await busy
    expect(started()).toEqual([answers.details])
    answers.details = { id: 'b', duration: null, live: true }
    await expect(downloadFromList({ id: 'b', duration: null, live: false } as never)).rejects.toThrow('live stream')
    expect(started()).toHaveLength(1)
    expect(starting.size).toBe(0)
  })
  it('still queues a video that cannot be looked up, so that you see what is wrong', async () => {
    answers.details = Promise.reject(new Error('offline'))
    const video = { id: 'a', duration: null, live: false }
    await downloadFromList(video as never)
    expect(started()).toEqual([video])
  })
  it('does nothing for videos that are here or on their way', async () => {
    store.library = [{ id: 'saved', missing: false }] as never
    store.downloads = [{ video: { id: 'queued' } }] as never
    for (const id of ['saved', 'queued']) await downloadFromList({ id, duration: 60, live: false } as never)
    expect(calls).toEqual([])
  })
})

describe('downloading on click', () => {
  const video = { id: 'a', title: 'From the list', live: false } as never
  const started = (): unknown[] => calls.filter(([name]) => name === 'startDownload').map(([, found]) => found)

  it('is off unless you switch it on', async () => {
    store.settings = { downloadOnOpen: false } as never
    await openVideo(video)
    expect(nav.page.name).toBe('video')
    expect(calls).toEqual([])
  })
  it('opens the page, looks the video up, then starts', async () => {
    store.settings = { downloadOnOpen: true } as never
    answers.details = { id: 'a', title: 'Looked up', live: false }
    const opening = openVideo(video)
    expect(nav.page.name).toBe('video')
    expect(starting.has('a')).toBe(true)
    await opening
    expect(starting.has('a')).toBe(false)
    expect(started()).toEqual([answers.details])
  })
  it('never starts a live stream, which a list may not mark as one', async () => {
    store.settings = { downloadOnOpen: true } as never
    answers.details = { id: 'a', live: true }
    await openVideo(video)
    await openVideo({ id: 'b', live: true } as never)
    expect(calls.map(([name, id]) => [name, id])).toEqual([['details', 'a']]) // No need to look up the second one.
    expect(started()).toEqual([])
  })
  it('does not download from a channel that is never downloaded from', async () => {
    store.settings = { downloadOnOpen: true } as never
    subs.channels = [{ id: 'UC1', neverDownload: true }, { id: 'UC2', neverDownload: false }] as never
    await openVideo({ id: 'a', channelId: 'UC1', live: false } as never)
    expect(nav.page.name).toBe('video')
    expect(calls).toEqual([])
    answers.details = { id: 'b', live: false }
    await openVideo({ id: 'b', channelId: 'UC2', live: false } as never)
    expect(started()).toEqual([answers.details])
  })
  it('leaves videos alone that are saved, in the queue, or whose file has gone', async () => {
    store.settings = { downloadOnOpen: true } as never
    store.library = [{ id: 'saved', missing: false }, { id: 'gone', missing: true }] as never
    store.downloads = [{ video: { id: 'queued' }, status: 'error' }] as never
    for (const id of ['saved', 'gone', 'queued']) await openVideo({ id, live: false } as never)
    expect(calls).toEqual([])
  })
  it('leaves the button to you if the video cannot be looked up', async () => {
    store.settings = { downloadOnOpen: true } as never
    answers.details = Promise.reject(new Error('offline'))
    await openVideo(video)
    expect(started()).toEqual([])
    expect(starting.size).toBe(0)
  })
})
