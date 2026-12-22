import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Database } from '../../src/main/db'
import { Lengths } from '../../src/main/lengths'
import { defaultSettings } from '../../src/shared/settings'

const HOUR = 3600_000
const DAY = 24 * HOUR
const NOW = 100 * DAY
const video = (id: string, published = NOW - DAY / 2, more = {}): never =>
  ({ id, title: id, published, short: false, viewCount: 1, duration: null, live: false, ...more }) as never

let folder: string
let db: Database
let asked: string[]
let changes: number
let now: number
let online: boolean
/** What YouTube lists for each channel. Channels without an entry fail. */
let uploads: Record<string, unknown[]>

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'sourcetube-lengths-'))
  db = new Database(join(folder, 'test.db'), defaultSettings(folder))
  asked = []
  changes = 0
  now = NOW
  online = true
  uploads = {}
})
afterEach(() => rmSync(folder, { recursive: true }))

const subscribe = (id: string, ...videos: never[]): void => {
  db.channels.add(id, id)
  db.channels.saveFeed(id, id, videos)
}
const create = (): Lengths => new Lengths({
  store: db.channels, pause: 0, online: () => online, onChange: () => changes++,
  uploads: async (id) => {
    asked.push(id)
    if (!uploads[id]) throw new Error('refused')
    return uploads[id] as never
  }
})
const run = (lengths: Lengths): Promise<void> => lengths.run(() => now)
const shown = (): Record<string, number | null> =>
  Object.fromEntries(db.channels.feed('videos', 100).map(({ id, duration }) => [id, duration]))

describe('lengths of videos in the feed', () => {
  it('are asked for once per channel, the one with the newest video first', async () => {
    subscribe('A', video('a1', NOW - 3 * HOUR), video('a2', NOW - 9 * HOUR))
    subscribe('B', video('b1', NOW - HOUR))
    uploads = { A: [video('a1', 0, { duration: 61 }), video('a2', 0, { duration: 125 })], B: [video('b1', 0, { duration: 10 })] }
    const lengths = create()
    await run(lengths)
    expect(asked).toEqual(['B', 'A'])
    expect(shown()).toEqual({ b1: 10, a1: 61, a2: 125 })
    expect(changes).toBe(1)
    now += 2 * HOUR
    await run(lengths)
    await run(create()) // After a restart.
    expect(asked).toHaveLength(2)
  })
  it('stay when the feed is checked again, and only channels with new videos are asked again', async () => {
    subscribe('A', video('a1'))
    subscribe('B', video('b1'))
    uploads = { A: [video('a1', 0, { duration: 61 })], B: [video('b1', 0, { duration: 10 })] }
    const lengths = create()
    await run(lengths)
    asked = []
    now += 2 * HOUR
    db.channels.saveFeed('A', 'A', [video('a1'), video('a2')])
    uploads.A!.push(video('a2', 0, { duration: 5 }))
    await run(lengths)
    expect(asked).toEqual(['A'])
    expect(shown()).toEqual({ a1: 61, a2: 5, b1: 10 })
  })
  it('of live streams are looked up later, at most once an hour', async () => {
    subscribe('A', video('a1'))
    uploads = { A: [video('a1', 0, { live: true, duration: 7 })] }
    const lengths = create()
    await run(lengths)
    expect(shown()).toEqual({ a1: null })
    now += HOUR / 2
    await run(lengths)
    expect(asked).toHaveLength(1)
    now += HOUR
    uploads = { A: [video('a1', 0, { duration: 7200 })] }
    await run(lengths)
    expect(shown()).toEqual({ a1: 7200 })
  })
  it('of videos that are no longer listed are given up, but not of new ones', async () => {
    subscribe('A', video('gone', NOW - 2 * DAY), video('new', NOW - HOUR))
    uploads = { A: [] }
    await run(create())
    expect([...db.channels.withoutLength().get('A')!].map(({ id }) => id)).toEqual(['new'])
    expect(shown()).toEqual({ gone: null, new: null })
  })
  it('wait after three failures in a row, and while there is no connection', async () => {
    for (const id of ['A', 'B', 'C', 'D']) subscribe(id, video(id.toLowerCase()))
    const lengths = create()
    online = false
    await run(lengths)
    expect(asked).toEqual([])
    online = true
    await run(lengths)
    expect(asked).toHaveLength(3)
    now += HOUR / 5
    await run(lengths)
    expect(asked).toHaveLength(3)
    now += HOUR / 5
    uploads = Object.fromEntries(['A', 'B', 'C', 'D'].map((id) => [id, [video(id.toLowerCase(), 0, { duration: 9 })]]))
    await run(lengths)
    expect(asked).toHaveLength(4) // The other three wait for an hour.
    expect(changes).toBe(1)
  })
  it('are asked for by only one run at a time', async () => {
    subscribe('A', video('a1'))
    uploads = { A: [] }
    const lengths = create()
    await Promise.all([run(lengths), run(lengths)])
    expect(asked).toEqual(['A'])
  })
  it('are added to a library from before they were stored', () => {
    const path = join(folder, 'old.db')
    const old = new Database(path, defaultSettings(folder))
    old.channels.add('A', 'A')
    old.channels.saveFeed('A', 'A', [video('a1')])
    const raw = new DatabaseSync(path)
    raw.exec('ALTER TABLE feed DROP COLUMN duration; PRAGMA user_version = 9')
    raw.close()
    const updated = new Database(path, defaultSettings(folder)).channels
    expect([...updated.withoutLength().keys()]).toEqual(['A'])
    updated.saveLengths(new Map([['a1', 30]]))
    expect(updated.feed('videos', 1)[0]!.duration).toBe(30)
  })
})
