import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { AutoDownload } from '../../src/main/autoDownload'
import { CleanFeed } from '../../src/main/cleanFeed'
import { cleanChannelOptions, type ChannelStore } from '../../src/main/channelStore'
import { Database } from '../../src/main/db'
import { parseFeed } from '../../src/main/feeds'
import { parseFreeTube } from '../../src/main/freetube'
import { KeepNewest } from '../../src/main/keepNewest'
import { Playing } from '../../src/main/playing'
import { Subscriptions } from '../../src/main/subscriptions'
import { channelFromText } from '../../src/shared/channel'
import { defaultSettings, type DownloadOptions, type Settings } from '../../src/shared/settings'
import type { FeedVideo, LibraryVideo, SubscriptionStatus, VideoDetails } from '../../src/shared/types'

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
        store, fetch: async (url) => fetch(url), online, interval: () => interval, onStatus: (s) => states.push(s), onFeed: () => {}, onNew: () => {}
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

describe('checking feeds while offline', () => {
  it('tries again soon if nothing could be reached, instead of after the whole interval', async () => {
    store.add(A, 'A')
    let requests = 0
    let reachable = false
    const subs = new Subscriptions({
      store, online: () => true, interval: () => 60, onStatus: () => {}, onFeed: () => {}, onNew: () => {},
      fetch: async () => {
        requests++
        if (!reachable) throw new Error('net::ERR_INTERNET_DISCONNECTED')
        return new Response(feedXml())
      }
    })
    const start = Date.now()
    await subs.checkIfDue(start)
    expect(subs.status().lastCheck).toBeNull()
    await subs.checkIfDue(start + 60_000) // Not every minute either.
    expect(requests).toBe(1)
    reachable = true
    await subs.checkIfDue(start + 6 * 60_000)
    expect(requests).toBe(2)
    expect(subs.status().lastCheck).not.toBeNull()
    expect(store.get(A)!.error).toBeNull()
  })
  it('does not count a check that was cut short by the connection', async () => {
    store.add(A, 'A')
    let online = true
    const subs = new Subscriptions({
      store, online: () => online, interval: () => 60, onStatus: () => {}, onFeed: () => {}, onNew: () => {},
      fetch: async () => {
        online = false
        throw new Error('net::ERR_TUNNEL_CONNECTION_FAILED')
      }
    })
    await subs.check()
    expect(subs.status().lastCheck).toBeNull()
  })
})

describe('keeping only the newest', () => {
  const video = (id: string, day: number, extra: Partial<LibraryVideo> = {}): LibraryVideo => ({
    ...item(id, 0), description: '', uploadDate: `2026010${day}`, filePath: '/x', folder: '/', fileSize: 1, audioOnly: false,
    downloadedAt: day, missing: false, position: 0, watched: true, auto: true, ...extra
  })
  let library: LibraryVideo[]
  let keep: KeepNewest
  let playing: Playing
  beforeEach(() => {
    store.add(A, 'A')
    playing = new Playing()
    keep = new KeepNewest({
      isNeeded: (id) => playing.has(id),
      channel: (id) => store.get(id),
      videos: () => library,
      remove: async (id) => { library = library.filter((v) => v.id !== id) }
    })
  })
  const left = async (): Promise<string[]> => {
    await keep.run(A)
    return library.map((v) => v.id)
  }

  it('deletes nothing by default, or once auto-download is off', async () => {
    library = [video('1', 1), video('2', 2)]
    store.update(A, { auto: true })
    expect(await left()).toEqual(['1', '2'])
    store.update(A, { auto: false, keepNewest: 1 })
    expect(await left()).toEqual(['1', '2'])
  })
  it('deletes watched videos beyond the limit, oldest first by upload date', async () => {
    library = [video('2', 2, { downloadedAt: 99 }), video('4', 4), video('1', 1), video('3', 3)]
    store.update(A, { auto: true, keepNewest: 3 })
    expect(await left()).toEqual(['2', '4', '3'])
  })
  it('keeps unfinished, hand-picked and other channels\' videos, and does not count them', async () => {
    library = [
      video('new', 9, { watched: false }), video('old', 1), video('unfinished', 2, { watched: false, position: 30 }),
      video('mine', 8, { auto: false }), video('gone', 7, { missing: true }), video('undated', 1, { uploadDate: null }),
      video('other', 1, { channelId: B }), video('second', 6)
    ]
    store.update(A, { auto: true, keepNewest: 3 })
    expect(await left()).toEqual(['new', 'unfinished', 'mine', 'gone', 'undated', 'other', 'second'])
  })
  it('leaves the video you are watching alone', async () => {
    library = [video('1', 1), video('2', 2), video('3', 3)]
    store.update(A, { auto: true, keepNewest: 1 })
    playing.set('2', true)
    playing.set('1', true)
    playing.set('1', true) // In a second window.
    playing.set('2', false) // Arrives late, after the next one has started.
    playing.set('1', false)
    expect(await left()).toEqual(['1', '3'])
    playing.set('1', false)
    expect(await left()).toEqual(['3'])
  })
})

describe('deleting what is no longer among the newest of the feed', () => {
  let library: Map<string, Partial<LibraryVideo>>
  let needed: string
  let failing: string
  const run = async (settings: Partial<Settings> = {}): Promise<string[]> => {
    await new CleanFeed({
      settings: () => ({ ...defaultSettings(dir), feedDownloads: 5, feedDelete: true, ...settings }),
      droppedOut: (count) => store.droppedOut(count),
      video: (id) => (library.get(id) ?? null) as LibraryVideo | null,
      isNeeded: (id) => id === needed,
      remove: async (id) => {
        if (id === failing) throw new Error('in use')
        library.delete(id)
      }
    }).run()
    return [...library.keys()]
  }
  const ids = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => String(from + i))
  beforeEach(() => {
    needed = failing = ''
    store.add(A, 'A')
    store.saveFeed(A, 'A', ids(1, 5).map((id) => item(id, Number(id))))
    library = new Map(ids(1, 5).map((id) => [id, { auto: true, watched: false, missing: false }]))
    for (const id of library.keys()) store.decide(id, 'feed')
  })
  const publish = (from: number, to: number): unknown => store.saveFeed(A, 'A', ids(from, to).map((id) => item(id, Number(id))))

  it('does not delete at once what came from a channel that is never downloaded from any more, only after enough newer videos', async () => {
    store.add(B, 'B')
    store.update(A, { neverDownload: true })
    expect(await run()).toEqual(ids(1, 5))
    const other = (...days: number[]): unknown => store.saveFeed(B, 'B', days.map((day) => ({ ...item(`b${day}`, day), channelId: B })))
    other(6, 7, 8, 9)
    publish(20, 29) // Its own new videos do not count: they are not downloaded.
    expect(await run()).toEqual(ids(1, 5))
    other(4.5) // Now there are five others, all newer than 1 to 4.
    expect(await run()).toEqual(['5'])
    other(10)
    expect(await run()).toEqual([])
  })
  it('deletes exactly the one that became too old, even if it was not watched', async () => {
    expect(await run()).toEqual(ids(1, 5))
    publish(6, 6)
    expect(await run()).toEqual(ids(2, 5))
    store.saveFeed(A, 'A', [item('short', 99, true)]) // Shorts push nothing out.
    expect(await run()).toEqual(ids(2, 5))
  })
  it('deletes nothing unless both settings are on', async () => {
    publish(6, 9)
    expect(await run({ feedDelete: false })).toEqual(ids(1, 5))
    expect(await run({ feedDownloads: 0 })).toEqual(ids(1, 5))
  })
  it('spares what you downloaded yourself, what a channel fetched, and what is needed', async () => {
    library.get('1')!.auto = false
    store.decide('2', 'queued')
    needed = '3'
    library.get('4')!.missing = true
    publish(6, 20)
    expect(await run()).toEqual(ids(1, 4))
    needed = ''
    expect(await run()).toEqual(['1', '2', '4'])
  })
  it('goes on after a failure, and tries that one again', async () => {
    publish(6, 20)
    failing = '2'
    expect(await run()).toEqual(['2'])
    failing = ''
    expect(await run()).toEqual([])
  })
  it('is known for each video in the library', () => {
    const db = new Database(join(dir, `${++n}.db`), defaultSettings(dir))
    db.channels.add(A, 'A')
    db.channels.saveFeed(A, 'A', [item('1', 1), item('2', 2)])
    db.channels.decide('1', 'feed')
    db.channels.decide('2', 'queued')
    for (const id of ['1', '2', '3']) {
      db.addVideo({ id, title: id, channel: '', duration: 1, viewCount: 1, description: '', uploadDate: null, filePath: '/x', fileSize: 1, audioOnly: false, downloadedAt: 1 })
    }
    expect(['1', '2', '3'].map((id) => db.video(id)!.fromFeed)).toEqual([true, false, false])
  })
  it('leaves everything alone when you unsubscribe', async () => {
    store.remove(A)
    expect(await run()).toEqual(ids(1, 5))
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
  let due: { id: string; channelId?: string }[]
  let retried: string[]
  let givenUp: string[]
  let settings: Settings

  beforeEach(() => {
    settings = defaultSettings(dir)
    queue = new Map()
    found = {}
    free = 500e9
    hold = null
    looked = []
    newest = []
    due = []
    retried = []
    givenUp = []
    store.add(A, 'A')
    auto = new AutoDownload({
      store,
      settings: () => settings,
      queue: { add: (video, options) => queue.set(video.id, options), has: (id) => queue.has(id), unfinished: () => queue.size, due: () => due as never, retry: (id) => retried.push(id), giveUp: (id) => givenUp.push(id) },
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
  it('gives up on failed downloads of a channel that is never downloaded from', async () => {
    store.update(A, { neverDownload: true })
    due = [{ id: 'never', channelId: A }, { id: 'fine', channelId: B }, { id: 'unknown' }]
    await auto.run()
    expect([givenUp, retried]).toEqual([['never'], ['fine', 'unknown']])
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
  describe('of the whole feed', () => {
    const other = (id: string, published: number): FeedVideo => ({ ...item(id, published), channelId: B })
    beforeEach(() => {
      store.add(B, 'B')
      settings.feedDownloads = 5
    })
    const drain = async (): Promise<string[]> => {
      const all: string[] = []
      for (let round = 0; round < 20; round++) {
        queue.clear()
        await auto.run()
        if (!queue.size) return all
        all.push(...queue.keys())
      }
      throw new Error('It never stops downloading.')
    }

    it('takes the newest of all channels, newest first, without Shorts', async () => {
      store.saveFeed(A, 'A', [item('1', 1), item('3', 3), item('5', 5), item('short', 9, true)])
      store.saveFeed(B, 'B', [other('2', 2), other('4', 4), other('6', 6)])
      expect(await drain()).toEqual(['6', '5', '4', '3', '2'])
    })
    it('takes nothing while it is off', async () => {
      settings.feedDownloads = 0
      store.saveFeed(A, 'A', [item('1', 1)])
      expect(await drain()).toEqual([])
    })
    it('counts videos you have or deleted, instead of going further back for them', async () => {
      store.saveFeed(A, 'A', [1, 2, 3, 4, 5].map((day) => item(String(day), day)))
      expect(await drain()).toHaveLength(5)
      store.saveFeed(A, 'A', [item('0', 0), item('have', 6)])
      expect(await drain()).toEqual([])
      store.saveFeed(A, 'A', [item('7', 7)])
      expect(await drain()).toEqual(['7'])
    })
    it('takes nothing from a channel that is never downloaded from, and gives its places to others', async () => {
      store.saveFeed(A, 'A', [1, 2, 3, 4, 5].map((day) => item(String(day), day)))
      store.update(B, { auto: true, neverDownload: true }, 0)
      store.saveFeed(B, 'B', [other('b6', 6), other('b7', 7)])
      expect(store.list().find((channel) => channel.id === B)).toMatchObject({ auto: false, neverDownload: true })
      expect((await drain()).sort()).toEqual(['1', '2', '3', '4', '5'])
      store.update(B, { neverDownload: false, auto: true }, 0)
      expect((await drain()).sort()).toEqual(['b6', 'b7'])
    })
    it('leaves a channel with its own automatic download to the rules of that channel', async () => {
      store.update(A, { auto: true, maxMinutes: 10, quality: '480' }, 3)
      store.update(B, { quality: '1080' })
      found.long = { duration: 601 }
      store.saveFeed(A, 'A', [item('before', 2), item('after', 4), item('long', 5)])
      store.saveFeed(B, 'B', [other('b', 6)])
      await auto.run()
      expect([...queue].map(([id, { quality }]) => [id, quality])).toEqual([['after', '480'], ['b', '1080'], ['before', '480']])
      expect(looked).toEqual(['after', 'long', 'b', 'before']) // Each only once.
      expect(store.droppedOut(0).sort()).toEqual(['b', 'before'])
    })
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
  it('retries failed downloads, but not while the disk is nearly full', async () => {
    due = [{ id: 'failed' }]
    free = 5e9
    await auto.run()
    expect(retried).toEqual([])
    expect(hold).toMatch(/less than 10 GB/)
    free = 50e9
    await auto.run()
    expect(retried).toEqual(['failed'])
    expect(hold).toBeNull()
  })
  it('fetches the latest videos on request', async () => {
    newest = [{ ...item('live', 9), live: true }, item('1', 8), item('have', 7), item('3', 6), item('4', 5)]
    expect(await auto.downloadLatest(A, 3)).toEqual({ added: 2, known: 1 })
    expect([...queue.keys()]).toEqual(['1', '3'])
    expect(queue.get('1')).toMatchObject({ quality: '720' })
  })
  it('uses the channel\'s own quality without automatic download too, but not its hidden limits', async () => {
    store.update(A, { quality: '480', videoFormat: 'mkv', maxMinutes: 10 })
    newest = [{ ...item('long', 3), duration: 601 }]
    await auto.downloadLatest(A, 1)
    expect([...queue]).toMatchObject([['long', { quality: '480', videoFormat: 'mkv' }]])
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
