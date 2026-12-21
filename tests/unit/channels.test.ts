import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanChannelOptions, type ChannelStore } from '../../src/main/channelStore'
import { Database } from '../../src/main/db'
import { fetchFeed } from '../../src/main/feeds'
import { readFreeTube } from '../../src/main/freetube'
import { Subscriptions } from '../../src/main/subscriptions'
import { defaultSettings } from '../../src/shared/settings'
import type { FeedVideo, SubscriptionStatus } from '../../src/shared/types'

/** A valid channel ID: channel('a'), channel('b') and so on. */
const channel = (letter: string): string => `UC${letter.repeat(22)}`
const [A, B, C] = [channel('a'), channel('b'), channel('c')]
const MINUTE = 60_000
const dir = mkdtempSync(join(tmpdir(), 'sourcetube-channels-'))
afterAll(() => rmSync(dir, { recursive: true }))

const feedXml = (name: string, ...ids: string[]): string => `<feed><title>${name}</title>${ids.map((id) =>
  `<entry><yt:videoId>${id}</yt:videoId><title>T</title><published>2026-01-01T00:00:00Z</published></entry>`).join('')}</feed>`
const item = (id: string, published: number, extra: Partial<FeedVideo> = {}): FeedVideo => ({
  id, title: id, channel: '', channelId: A, duration: null, viewCount: 1, thumbnail: '', live: false, published, short: false, ...extra
})

let n = 0
let store: ChannelStore
let subs: Subscriptions
let states: SubscriptionStatus[]
let feedChanges: number
let announced: string[][]
let online: boolean
let requested: string[]
/** What YouTube answers for a channel. */
let answer: (id: string) => Response | Promise<Response>

beforeEach(() => {
  store = new Database(join(dir, `${++n}.db`), defaultSettings(dir)).channels
  states = []
  feedChanges = 0
  announced = []
  online = true
  requested = []
  answer = () => new Response(feedXml('Name'))
  subs = new Subscriptions({
    store, online: () => online, interval: () => 60, onStatus: (state) => states.push(state), onFeed: () => feedChanges++, onNew: (videos) => announced.push(videos.map((video) => `${video.channel}: ${video.id}`)),
    fetch: async (url) => {
      const id = new URL(url).searchParams.get('channel_id')!
      requested.push(id)
      return answer(id)
    }
  })
})
afterEach(() => vi.useRealTimers())

const idle = (): Promise<unknown> => vi.waitUntil(() => !subs.status().checking)
/** Holds every answer back until it is let go. */
function holdAnswers(): { waiting: string[]; release(): void } {
  const held: (() => void)[] = []
  const waiting: string[] = []
  answer = (id) => new Promise((resolve) => {
    waiting.push(id)
    held.push(() => resolve(new Response(feedXml(`Name of ${id}`, 'aqz-KE-bpKQ'))))
  })
  return { waiting, release: () => held.splice(0).forEach((go) => go()) }
}

describe('subscribing', () => {
  it('shows the channel at once, then fetches only its videos', async () => {
    store.add(B, 'B')
    answer = () => new Response(feedXml('Real name', 'aqz-KE-bpKQ'))
    subs.subscribe(A, 'Typed name')
    expect(store.get(A)!.name).toBe('Typed name')
    expect(feedChanges).toBe(1)
    await idle()
    expect(requested).toEqual([A])
    expect(store.get(A)!.name).toBe('Real name')
    expect(store.feed('videos', 10)).toHaveLength(1)
    expect(feedChanges).toBe(2)
  })
  it('does not put off the regular check of all channels', async () => {
    store.add(B, 'B')
    subs.subscribe(A, 'A')
    await idle()
    expect(subs.status().lastCheck).toBeNull()
    await subs.checkIfDue()
    expect(requested.sort()).toEqual([A, A, B])
  })
  it('includes a channel that is added during a check', async () => {
    store.add(A, 'A')
    const { waiting, release } = holdAnswers()
    const checking = subs.check()
    await vi.waitUntil(() => waiting.length === 1)
    subs.subscribe(B, 'B')
    expect(waiting).toEqual([A])
    release()
    await vi.waitUntil(() => waiting.length === 2)
    release()
    await checking
    expect(store.get(B)!.name).toBe(`Name of ${B}`)
    expect(requested).toEqual([A, B]) // Not the first one again, and it does not go on forever.
  })
  it('asks only for channels added meanwhile, not for all of them again', async () => {
    for (const id of [A, B]) store.add(id, 'X')
    const held = holdAnswers()
    subs.subscribe(C, 'C')
    const [D, E] = [channel('d'), channel('e')]
    subs.subscribe(D, 'D')
    subs.subscribe(E, 'E')
    await vi.waitUntil(() => held.waiting.length)
    answer = () => new Response(feedXml('Name'))
    held.release()
    await vi.waitUntil(() => requested.length >= 3)
    await idle()
    expect(requested).toEqual([C, D, E])
  })
  it('checks everything after all if that was asked for meanwhile', async () => {
    for (const id of [A, B]) store.add(id, 'X')
    const held = holdAnswers()
    subs.subscribe(C, 'C')
    void subs.check()
    subs.subscribe(channel('d'), 'D')
    await vi.waitUntil(() => held.waiting.length)
    answer = () => new Response(feedXml('Name'))
    held.release()
    await vi.waitUntil(() => requested.length === 5)
    await idle()
    expect(requested.slice(1).sort()).toEqual([A, B, C, channel('d')])
  })
  it('is tried again soon if the connection was down at that moment', async () => {
    await subs.check() // The last regular check is recent.
    online = false
    subs.subscribe(A, 'A')
    await idle()
    expect(requested).toEqual([])
    online = true
    await subs.checkIfDue(Date.now() + 6 * MINUTE)
    expect(requested).toEqual([A])
    await subs.checkIfDue(Date.now() + 12 * MINUTE) // Back to the usual interval.
    expect(requested).toEqual([A])
  })
  it('does not bring back a channel you leave while it is being fetched', async () => {
    const { waiting, release } = holdAnswers()
    subs.subscribe(A, 'A')
    await vi.waitUntil(() => waiting.length === 1)
    subs.unsubscribe(A)
    release()
    await idle()
    expect(store.list()).toEqual([])
    store.add(A, 'A')
    expect(store.feed('videos', 10)).toEqual([]) // Its videos were not saved either.
  })
})

describe('importing', () => {
  it('counts new and known channels, and checks them', async () => {
    store.add(A, 'A')
    expect(subs.importChannels([{ id: A, name: 'Other' }, { id: B, name: 'B' }, { id: C, name: '' }])).toEqual({ added: 2, known: 1 })
    expect(store.get(A)!.name).toBe('A')
    expect(store.get(C)!.name).toBe(C) // Until its feed tells the name.
    await idle()
    expect(requested.sort()).toEqual([A, B, C])
  })
  it('asks YouTube nothing if every channel is known', async () => {
    store.add(A, 'A')
    expect(subs.importChannels([{ id: A, name: 'A' }])).toEqual({ added: 0, known: 1 })
    expect(subs.status().checking).toBe(false)
    expect(requested).toEqual([])
  })
  it('reads FreeTube\'s file, and says so if it holds no channels', async () => {
    const file = join(dir, 'profiles.db')
    writeFileSync(file, `${JSON.stringify({ _id: 'x', subscriptions: [{ id: A, name: 'Ä' }, { id: B }] })}\n`)
    expect(await readFreeTube(file)).toEqual([{ id: A, name: 'Ä' }, { id: B, name: '' }])
    writeFileSync(file, 'something else')
    await expect(readFreeTube(file)).rejects.toThrow('No FreeTube subscriptions')
  })
})

describe('a check', () => {
  it('asks for at most four channels at once, and reports how far it is', async () => {
    const ids = [...'abcdefghi'].map(channel)
    ids.forEach((id) => store.add(id, id))
    const { waiting, release } = holdAnswers()
    const checking = subs.check()
    for (const expected of [4, 8, 9]) {
      await vi.waitUntil(() => waiting.length >= expected)
      expect(waiting).toHaveLength(expected)
      release()
    }
    await checking
    expect([...requested].sort()).toEqual(ids)
    expect(states[0]).toMatchObject({ checking: true, done: 0, total: 9 })
    expect(states.filter((state) => state.checking).map((state) => state.done)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(states.at(-1)).toMatchObject({ checking: false, done: 9 })
  })
  it('stops asking once the connection is down', async () => {
    ;[...'abcdefghi'].forEach((letter) => store.add(channel(letter), letter))
    answer = () => {
      online = false
      throw new Error('net::ERR_PROXY_CONNECTION_FAILED')
    }
    await subs.check()
    expect(requested.length).toBeLessThanOrEqual(4)
    expect(subs.status()).toMatchObject({ checking: false, lastCheck: null })
    expect(store.get(requested[0]!)!.error).toBe('YouTube could not be reached.')
  })
  it('is not done if the connection went down after the first answers', async () => {
    ;[...'abcdefghi'].forEach((letter) => store.add(channel(letter), letter))
    answer = () => {
      online = false
      return new Response(feedXml('Name'))
    }
    await subs.check()
    expect(subs.status().lastCheck).toBeNull()
    answer = () => new Response(feedXml('Name'))
    online = true
    await subs.checkIfDue(Date.now() + 6 * MINUTE)
    expect(new Set(requested).size).toBe(9)
    expect(subs.status().lastCheck).not.toBeNull()
  })
  it('counts as done if at least one channel answered', async () => {
    store.add(A, 'A')
    store.add(B, 'B')
    answer = (id) => {
      if (id === A) throw new Error('The operation was aborted due to timeout')
      return new Response(feedXml('B'))
    }
    await subs.check()
    expect(subs.status().lastCheck).not.toBeNull()
    expect(store.get(A)!.error).toBe('YouTube could not be reached.')
  })
  it('has nothing to do without channels', async () => {
    await subs.check()
    expect(requested).toEqual([])
    expect(subs.status()).toMatchObject({ checking: false, lastCheck: expect.any(Number) })
  })
  it('can run again after a result could not be saved, for example because the disk was full', async () => {
    store.add(A, 'A')
    const full = (): never => { throw new Error('database or disk is full') }
    const broken = [vi.spyOn(store, 'saveFeed').mockImplementation(full), vi.spyOn(store, 'setError').mockImplementation(full)]
    await expect(subs.check()).rejects.toThrow('disk is full')
    expect(subs.status()).toMatchObject({ checking: false, lastCheck: null })
    broken.forEach((spy) => spy.mockRestore())
    await subs.check()
    expect(store.get(A)!.name).toBe('Name')
  })
  it('keeps the reason why automatic downloads wait, and reports it only when it changes', async () => {
    subs.setHold('full')
    subs.setHold('full')
    expect(states).toHaveLength(1)
    await subs.check()
    expect(subs.status().hold).toBe('full')
    subs.setHold(null)
    expect(subs.status().hold).toBeNull()
  })
})

describe('announcing new videos', () => {
  const [one, two, three] = ['aqz-KE-bpKQ', 'jNQXAC9IVRw', 'aaaaaaaaaa0']
  const short = `<entry><yt:videoId>aaaaaaaaaa4</yt:videoId><published>2026-01-01T00:00:00Z</published><link href="https://www.youtube.com/shorts/aaaaaaaaaa4"/></entry>`

  it('tells once per check, for all channels together', async () => {
    store.add(A, 'A')
    store.add(B, 'B')
    answer = (id) => new Response(feedXml(id === A ? 'A' : 'B', id === A ? one! : two!))
    await subs.check()
    expect(announced).toEqual([]) // What a channel had before you subscribed is not news.
    answer = (id) => new Response(feedXml(id === A ? 'A' : 'B', id === A ? three! : two!, id === A ? one! : 'aaaaaaaaaa8'))
    await subs.check()
    expect(announced.map((list) => list.sort())).toEqual([['A: aaaaaaaaaa0', 'B: aaaaaaaaaa8']])
    await subs.check()
    expect(announced).toHaveLength(1)
  })
  it('leaves out Shorts', async () => {
    store.add(A, 'A')
    answer = () => new Response(feedXml('A', one!))
    await subs.check()
    answer = () => new Response(feedXml('A', one!).replace('</feed>', `${short}</feed>`))
    await subs.check()
    expect(store.feed('shorts', 9)).toHaveLength(1)
    expect(announced).toEqual([])
  })
})

describe('fetching a feed', () => {
  const fetching = async (...responses: Response[]): Promise<{ result: unknown; inits: RequestInit[] }> => {
    vi.useFakeTimers() // It waits a second before the second attempt.
    const inits: RequestInit[] = []
    const result = fetchFeed(async (_url, init) => {
      inits.push(init)
      return responses.shift()!
    }, A).then((feed) => feed.name, (error: Error) => error.message)
    await vi.advanceTimersByTimeAsync(1000)
    return { result: await result, inits }
  }
  it('tries once more, without cookies', async () => {
    const { result, inits } = await fetching(new Response(null, { status: 500 }), new Response(feedXml('Back')))
    expect(result).toBe('Back')
    expect(inits).toHaveLength(2)
    for (const init of inits) expect(init).toMatchObject({ credentials: 'omit', cache: 'no-store' })
  })
  it('then says what is wrong', async () => {
    const twice = (status: number): Promise<{ result: unknown }> => fetching(new Response(null, { status }), new Response(null, { status }))
    expect((await twice(404)).result).toMatch(/may have been removed/)
    expect((await twice(503)).result).toMatch(/error 503/)
    expect((await fetching(new Response('<html>Consent</html>'))).result).toMatch(/something other than a feed/)
  })
})

describe('stored channels', () => {
  it('are sorted by name, whatever the case', () => {
    store.add(A, 'beta')
    store.add(B, 'Alpha')
    store.add(C, 'Gamma')
    expect(store.list().map((c) => c.name)).toEqual(['Alpha', 'beta', 'Gamma'])
  })
  it('keep the 100 newest videos each', () => {
    store.add(A, 'A')
    store.add(B, 'B')
    store.saveFeed(B, 'B', [item('old', 1)])
    store.saveFeed(A, 'A', Array.from({ length: 105 }, (_, i) => item(`v${i}`, i + 10)))
    const ids = store.feed('videos', 500).map((video) => video.id)
    expect(ids).toHaveLength(101)
    expect([ids[0], ids[99], ids[100]]).toEqual(['v104', 'v5', 'old'])
    expect(store.feed('videos', 2)).toHaveLength(2)
  })
  it('take over new titles and views, but remember what was decided', () => {
    store.add(A, 'A')
    store.update(A, { auto: true }, 1)
    store.saveFeed(A, 'A', [item('x', 5)])
    store.decide('x', 'skipped')
    store.saveFeed(A, 'A', [item('x', 5, { title: 'Better title', viewCount: 99 })])
    expect(store.feed('videos', 1)[0]).toMatchObject({ title: 'Better title', viewCount: 99 })
    expect(store.candidates()).toEqual([])
  })
  it('can be kept from downloading anything, which also switches automatic download off', () => {
    store.add(A, 'A')
    expect(store.get(A)!.neverDownload).toBe(false) // Also for channels saved before this existed.
    store.update(A, { auto: true }, 1)
    store.saveFeed(A, 'A', [item('x', 5)])
    expect(store.candidates()).toHaveLength(1)
    store.update(A, cleanChannelOptions({ neverDownload: 'yes' }))
    expect(store.get(A)!.neverDownload).toBe(false)
    store.update(A, cleanChannelOptions({ neverDownload: true }))
    expect(store.get(A)).toMatchObject({ neverDownload: true, auto: false })
    store.update(A, { auto: true })
    expect([store.get(A)!.auto, store.candidates()]).toEqual([false, []])
  })
  it('show an error until the next success', () => {
    store.add(A, 'A')
    store.setError(A, 'broken')
    expect(store.get(A)!.error).toBe('broken')
    store.saveFeed(A, '', [])
    expect(store.get(A)).toMatchObject({ error: null })
  })
  it('start afresh after leaving and subscribing again', () => {
    store.add(A, 'A')
    store.update(A, { auto: true, quality: '480' })
    store.saveFeed(A, 'A', [item('x', 5)])
    store.remove(A)
    expect(store.add(A, 'A')).toBe(true)
    expect(store.add(A, 'A')).toBe(false)
    expect(store.get(A)).toMatchObject({ auto: false, quality: null })
    expect(store.feed('videos', 9)).toEqual([])
  })
  it('can be put into groups, which narrow down the feed', () => {
    store.add(A, 'A')
    store.add(B, 'B')
    store.saveFeed(A, 'A', [item('a', 2)])
    store.saveFeed(B, 'B', [item('b', 1)])
    store.update(A, cleanChannelOptions({ groups: [' Music ', 'News', 'Music', '', 7] }))
    store.update(B, { groups: ["Rock'n'roll"] })
    expect(store.get(A)!.groups).toEqual(['Music', 'News'])
    const ids = (group?: string): string[] => store.feed('videos', 9, group).map((video) => video.id)
    expect([ids(), ids('Music'), ids("Rock'n'roll"), ids('music')]).toEqual([['a', 'b'], ['a'], ['b'], []])
    store.update(A, { auto: true })
    expect(store.get(A)!.groups).toEqual(['Music', 'News'])
  })
  it('refuse odd groups', () => {
    expect(cleanChannelOptions({ groups: 'Music' })).toEqual({})
    expect(cleanChannelOptions({ groups: Array.from({ length: 30 }, (_, i) => `g${i}`) }).groups).toHaveLength(10)
    expect(cleanChannelOptions({ groups: ['x'.repeat(99)] }).groups).toEqual(['x'.repeat(40)])
  })
  it('ignore changes to a channel that is not there', () => {
    store.update(A, { auto: true })
    store.saveFeed(A, 'A', [item('x', 5)])
    expect([store.list(), store.feed('videos', 9)]).toEqual([[], []])
  })
})
