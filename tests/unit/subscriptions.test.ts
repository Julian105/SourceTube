import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { AutoDownload } from '../../src/main/autoDownload'
import { cleanChannelOptions, type ChannelStore } from '../../src/main/channelStore'
import { Database } from '../../src/main/db'
import { parseFeed } from '../../src/main/feeds'
import { parseFreeTube } from '../../src/main/freetube'
import { Subscriptions } from '../../src/main/subscriptions'
import { channelFromText } from '../../src/shared/channel'
import { defaultSettings, type DownloadOptions } from '../../src/shared/settings'
import type { FeedVideo, SubscriptionStatus, VideoDetails } from '../../src/shared/types'

const A = `UC${'a'.repeat(22)}`
const B = `UC${'b'.repeat(22)}`
const dir = mkdtempSync(join(tmpdir(), 'sourcetube-subs-'))
afterAll(() => rmSync(dir, { recursive: true }))

let n = 0
let store: ChannelStore
beforeEach(() => {
  store = new Database(join(dir, `${++n}.db`), defaultSettings(dir)).channels
})

const entry = (id: string, published: string, kind = 'watch?v='): string => `<entry><yt:videoId>${id}</yt:videoId>
  <title>Q&amp;A &#39;one&#39; &lt;3</title><link rel="alternate" href="https://www.youtube.com/${kind}${id}"/>
  <published>${published}</published><media:statistics views="12"/></entry>`
const feedXml = (...entries: string[]): string => `<?xml version="1.0"?><feed><title>Tom &amp; Co</title>${entries.join('')}</feed>`
const item = (id: string, published: number, short = false): FeedVideo => ({
  id, title: id, channel: '', channelId: A, duration: null, viewCount: 1, thumbnail: '', live: false, published, short
})

describe('reading channels', () => {
  it('understands channel links and handles', () => {
    expect(channelFromText(`https://www.youtube.com/channel/${A}/videos`)).toBe(A)
    expect(channelFromText('youtube.com/@Blender?x=1')).toBe('@Blender')
    expect(channelFromText('https://www.youtube.com/@%E3%81%82%E3%81%84%E3%81%86')).toBe('@あいう')
    for (const text of ['blender', 'me @ home', 'https://evil.com/@Blender', 'youtube.com/feed/trending'])
      expect(channelFromText(text)).toBeNull()
  })
  it('reads a feed', () => {
    const feed = parseFeed(feedXml(entry('aqz-KE-bpKQ', '2026-01-02T00:00:00+00:00'), entry('jNQXAC9IVRw', '2026-01-01T00:00:00+00:00', 'shorts/')), A)
    expect(feed.name).toBe('Tom & Co')
    expect(feed.videos).toMatchObject([
      { id: 'aqz-KE-bpKQ', title: 'Q&A \'one\' <3', short: false, viewCount: 12, published: Date.UTC(2026, 0, 2) },
      { id: 'jNQXAC9IVRw', short: true }
    ])
    expect(() => parseFeed('<html>', A)).toThrow()
  })
  it('reads FreeTube profiles, where later lines win', () => {
    const line = (id: string, ...channels: string[]): string =>
      JSON.stringify({ _id: id, subscriptions: channels.map((c) => ({ id: c, name: 'N' })) })
    expect(parseFreeTube([line('all', A), line('x', A, B), '{"_id":"x","$$deleted":true}', 'broken{', ''].join('\n')))
      .toEqual([{ id: A, name: 'N' }])
    expect(parseFreeTube(line('all', 'not-a-channel'))).toEqual([])
  })
  it('ignores invalid channel options', () => {
    expect(cleanChannelOptions({ auto: 'yes', quality: '9000', maxMinutes: -1, skipShorts: false })).toEqual({ skipShorts: false })
  })
})

describe('checking feeds', () => {
  const make = (fetch: (url: string) => Response, interval = 60, online = () => true): { subs: Subscriptions; states: SubscriptionStatus[] } => {
    const states: SubscriptionStatus[] = []
    return {
      states,
      subs: new Subscriptions({
        store, fetch: async (url) => fetch(url), online, interval: () => interval, onStatus: (s) => states.push(s), onFeed: () => {}
      })
    }
  }
  it('keeps going when one channel fails', async () => {
    store.add(A, 'A')
    store.add(B, 'B')
    const { subs } = make((url) => url.includes(A)
      ? new Response(null, { status: 404 })
      : new Response(feedXml(entry('aqz-KE-bpKQ', '2026-01-02T00:00:00Z'))))
    await subs.check()
    expect(store.get(A)!.error).toMatch(/no feed/)
    expect(store.get(B)).toMatchObject({ error: null, name: 'Tom & Co' })
    expect(store.feed('videos', 10)).toHaveLength(1)
    store.remove(B)
    expect(store.feed('videos', 10)).toHaveLength(0)
  })
  it('keeps videos and Shorts apart', () => {
    store.add(A, 'A')
    store.saveFeed(A, 'A', [item('v', 1), item('s', 2, true)])
    expect(store.feed('videos', 10).map((v) => v.id)).toEqual(['v'])
    expect(store.feed('shorts', 10).map((v) => v.id)).toEqual(['s'])
  })
  it('checks at startup and then at the chosen interval, but not when turned off or offline', async () => {
    store.add(A, 'A')
    let requests = 0
    const count = (): Response => {
      requests++
      return new Response(feedXml())
    }
    const { subs } = make(count)
    await subs.checkIfDue()
    await subs.checkIfDue()
    expect(requests).toBe(1)
    await subs.checkIfDue(Date.now() + 61 * 60_000)
    expect(requests).toBe(2)
    await make(count, 0).subs.checkIfDue()
    await make(count, 60, () => false).subs.checkIfDue()
    expect(requests).toBe(2)
  })
})

describe('automatic downloads', () => {
  const NOW = 1_000_000
  let queue: Map<string, DownloadOptions>
  let found: Record<string, Partial<VideoDetails> | Error>
  let free: number
  let hold: string | null
  let looked: string[]
  let auto: AutoDownload
  let newest: FeedVideo[]

  beforeEach(() => {
    queue = new Map()
    found = {}
    free = 500e9
    hold = null
    looked = []
    newest = []
    store.add(A, 'A')
    auto = new AutoDownload({
      store,
      settings: () => defaultSettings(dir),
      queue: { add: (video, options) => queue.set(video.id, options), has: (id) => queue.has(id), unfinished: () => queue.size },
      inLibrary: (id) => id === 'have',
      details: async (id) => {
        looked.push(id)
        const result = found[id] ?? {}
        if (result instanceof Error) throw result
        return { ...item(id, 0), description: '', uploadDate: null, duration: 60, ...result }
      },
      newest: async () => newest,
      checkFolder: async () => ({ ok: true, message: null, freeBytes: free }),
      online: () => true,
      onHold: (reason) => (hold = reason)
    })
  })
  const run = async (...videos: FeedVideo[]): Promise<string[]> => {
    store.saveFeed(A, 'A', videos)
    await auto.run()
    return [...queue.keys()]
  }

  it('does nothing unless switched on', async () => {
    expect(await run(item('new', NOW + 1))).toEqual([])
    expect(looked).toEqual([])
  })
  it('takes only videos published after it was switched on', async () => {
    store.update(A, { auto: true }, NOW)
    store.update(A, { maxMinutes: 0 }, NOW + 50) // Other changes must not move the starting point.
    expect(await run(item('old', NOW - 1), item('new', NOW + 1))).toEqual(['new'])
  })
  it('skips Shorts, long videos and ones you already have', async () => {
    store.update(A, { auto: true, maxMinutes: 10 }, NOW)
    found.long = { duration: 601 }
    expect(await run(item('short', NOW + 1, true), item('long', NOW + 2), item('have', NOW + 3), item('fine', NOW + 4))).toEqual(['fine'])
    expect(looked).toEqual(['long', 'fine'])
  })
  it('uses the channel\'s own quality', async () => {
    store.update(A, { auto: true, quality: '480' }, NOW)
    await run(item('new', NOW + 1))
    expect(queue.get('new')).toMatchObject({ quality: '480', videoFormat: 'compatible', folder: dir })
  })
  it('never downloads the same video twice, even after it was deleted', async () => {
    store.update(A, { auto: true }, NOW)
    await run(item('new', NOW + 1))
    queue.clear()
    expect(await run(item('new', NOW + 1))).toEqual([])
  })
  it('waits while the disk is nearly full, then continues', async () => {
    store.update(A, { auto: true }, NOW)
    free = 5e9
    expect(await run(item('new', NOW + 1))).toEqual([])
    expect(hold).toMatch(/less than 10 GB/)
    free = 50e9
    await auto.run()
    expect([...queue.keys()]).toEqual(['new'])
    expect(hold).toBeNull()
  })
  it('fetches the latest videos on request', async () => {
    newest = [{ ...item('live', 9), live: true }, item('1', 8), item('have', 7), item('3', 6), item('4', 5)]
    expect(await auto.downloadLatest(A, 3)).toEqual({ added: 2, known: 1 })
    expect([...queue.keys()]).toEqual(['1', '3'])
    expect(queue.get('1')).toMatchObject({ quality: '720' })
  })
  it('applies the channel\'s own limits to the latest videos', async () => {
    store.update(A, { auto: true, quality: '480', maxMinutes: 10 }, NOW)
    newest = [{ ...item('long', 3), duration: 601 }, { ...item('1', 2), duration: 600 }, item('2', 1)]
    expect(await auto.downloadLatest(A, 1)).toEqual({ added: 1, known: 0 })
    expect([...queue]).toMatchObject([['1', { quality: '480' }]])
  })
  it('queues only a few at a time', async () => {
    store.update(A, { auto: true }, NOW)
    expect(await run(...['1', '2', '3', '4', '5'].map((id, i) => item(id, NOW + 1 + i)))).toEqual(['1', '2', '3'])
    queue.clear()
    await auto.run()
    expect([...queue.keys()]).toEqual(['4', '5'])
  })
  it('waits for live streams, gives up on private videos, and retries after a rate limit', async () => {
    store.update(A, { auto: true }, NOW)
    found = { live: { live: true }, private: new Error('Private video'), limited: new Error('This content isn\'t available, try again later') }
    expect(await run(item('live', NOW + 1), item('private', NOW + 2), item('limited', NOW + 3))).toEqual([])
    expect(store.candidates().map((c) => c.video.id)).toEqual(['live', 'limited'])
    await auto.run()
    expect(looked).toEqual(['live', 'private', 'limited']) // Not asked again right away.
  })
})
