import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Database, type StoredVideo } from '../../src/main/db'
import type { DownloadJob } from '../../src/main/downloadJob'
import { Queue } from '../../src/main/queue'
import { defaultSettings, downloadOptions } from '../../src/shared/settings'
import type { VideoSummary } from '../../src/shared/types'

const dir = mkdtempSync(join(tmpdir(), 'sourcetube-queue-'))
afterAll(() => rmSync(dir, { recursive: true }))
const settings = defaultSettings(join(dir, 'videos'))
const options = downloadOptions(settings)
const video = (id: string): VideoSummary => ({ id, title: id, channel: '', duration: 1, viewCount: 1, thumbnail: '', live: false })
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5))

let files = 0
let path: string
let db: Database
let jobs: Map<string, { finish(): void; fail(message: string): void }>
let started: string[]
let online: boolean

const makeQueue = (): Queue =>
  new Queue({
    store: db,
    startJob(id): DownloadJob {
      started.push(id)
      const { promise, resolve, reject } = Promise.withResolvers<StoredVideo>()
      jobs.set(id, {
        finish: () => resolve({
          id, title: id, channel: '', duration: 1, viewCount: 1, description: '', uploadDate: null,
          filePath: '/x', fileSize: 1, audioOnly: false, downloadedAt: 1
        }),
        fail: (message) => reject(new Error(message))
      })
      return { done: promise, stop: () => reject(new Error('stopped')) }
    },
    parallel: () => 2,
    online: () => online,
    onChange: () => {},
    onFinished: async (v) => db.addVideo(v)
  })
const statuses = (queue: Queue): string[] => queue.list().map((s) => `${s.video.id}:${s.status}`)

beforeEach(() => {
  path = join(dir, `${++files}.db`)
  db = new Database(path, settings)
  jobs = new Map()
  started = []
  online = true
})

describe('queue', () => {
  it('remembers across a restart which downloads were automatic', async () => {
    makeQueue().add(video('a'), options, true)
    const queue = makeQueue()
    queue.add(video('b'), options)
    queue.next()
    for (const id of ['a', 'b']) jobs.get(id)!.finish()
    await tick()
    expect([db.video('a')!.auto, db.video('b')!.auto]).toEqual([true, false])
  })
  it('respects the parallel limit and moves on when one finishes', async () => {
    const queue = makeQueue()
    for (const id of ['a', 'b', 'c']) queue.add(video(id), options)
    expect(started).toEqual(['a', 'b'])
    jobs.get('a')!.finish()
    await tick()
    expect(started).toEqual(['a', 'b', 'c'])
    expect(db.video('a')).not.toBeNull()
  })
  it('keeps going after a failure, and can retry', async () => {
    const queue = makeQueue()
    queue.add(video('a'), options)
    jobs.get('a')!.fail('Private video')
    await tick()
    expect(queue.list()[0]).toMatchObject({ status: 'error', error: 'Private video' })
    queue.resume('a')
    expect(statuses(queue)).toEqual(['a:downloading'])
  })
  it('plans to retry failed automatic downloads, at most three times, even across restarts', async () => {
    const later = Date.now() + 31 * 60_000
    let queue = makeQueue()
    queue.add(video('a'), options, true)
    for (let tries = 0; tries < 3; tries++) {
      jobs.get('a')!.fail('Could not reach YouTube.')
      await tick()
      queue = makeQueue()
      expect(queue.due()).toEqual([])
      expect(queue.due(later)).toMatchObject([{ id: 'a' }])
      queue.retry('a')
      expect(statuses(queue)).toEqual(['a:downloading'])
    }
    jobs.get('a')!.fail('Could not reach YouTube.')
    await tick()
    expect(queue.due(later)).toEqual([])
    queue.resume('a') // By hand: starts counting again.
    jobs.get('a')!.fail('Could not reach YouTube.')
    await tick()
    expect(queue.due(later)).toMatchObject([{ id: 'a' }])
  })
  it('can give up on retrying, but you can still try it yourself', async () => {
    const later = Date.now() + 31 * 60_000
    const queue = makeQueue()
    queue.add(video('a'), options, true)
    queue.giveUp('a')
    expect(statuses(queue)).toEqual(['a:downloading']) // Only for failed ones.
    jobs.get('a')!.fail('Could not reach YouTube.')
    await tick()
    queue.giveUp('a')
    expect(queue.list()[0]).toMatchObject({ status: 'error', error: 'Could not reach YouTube.', retryAt: null })
    expect([queue.due(later), makeQueue().due(later)]).toEqual([[], []])
    queue.resume('a')
    expect(statuses(queue)).toEqual(['a:downloading'])
  })
  it('does not retry private videos, or downloads you started yourself', async () => {
    const queue = makeQueue()
    queue.add(video('a'), options, true)
    queue.add(video('b'), options)
    jobs.get('a')!.fail('Private video')
    jobs.get('b')!.fail('Could not reach YouTube.')
    await tick()
    expect(queue.due(Infinity)).toEqual([])
  })
  it('pauses, frees the slot, resumes and cancels', async () => {
    const queue = makeQueue()
    for (const id of ['a', 'b', 'c']) queue.add(video(id), options)
    await queue.pause('a')
    expect(statuses(queue)).toEqual(['a:paused', 'b:downloading', 'c:downloading'])
    await queue.cancel('b')
    queue.resume('a')
    expect(statuses(queue)).toEqual(['a:downloading', 'c:downloading'])
  })
  it('waits instead of failing while the connection is down', async () => {
    const queue = makeQueue()
    queue.add(video('a'), options)
    online = false
    await queue.restartRunning()
    expect(statuses(queue)).toEqual(['a:queued'])
    online = true
    queue.next()
    expect(statuses(queue)).toEqual(['a:downloading'])
  })
  it('remembers everything across a restart', async () => {
    const first = makeQueue()
    for (const id of ['a', 'b', 'c']) first.add(video(id), options)
    await first.pause('b')
    first.close()
    await tick()
    db = new Database(path, settings)
    started = []
    const second = makeQueue()
    expect(statuses(second)).toEqual(['a:queued', 'b:paused', 'c:queued'])
    second.next()
    expect(started).toEqual(['a', 'c'])
  })
})

describe('database', () => {
  it('upgrades a library from the first version without losing anything', () => {
    const old = join(dir, 'old.db')
    const raw = new DatabaseSync(old)
    raw.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE videos (id TEXT PRIMARY KEY, title TEXT NOT NULL, channel TEXT NOT NULL, duration REAL, viewCount INTEGER,
        description TEXT NOT NULL, uploadDate TEXT, filePath TEXT NOT NULL, fileSize INTEGER NOT NULL, audioOnly INTEGER NOT NULL, downloadedAt INTEGER NOT NULL);
      INSERT INTO settings VALUES ('quality', '"1080"');
      INSERT INTO videos VALUES ('v', 'T', 'C', 1, 2, 'D', NULL, '/f', 3, 0, 4);`)
    raw.close()
    for (let opens = 0; opens < 2; opens++) {
      const upgraded = new Database(old, settings)
      expect(upgraded.settings()).toMatchObject({ quality: '1080', connection: 'direct', blockIfDown: true })
      expect(upgraded.videos()).toHaveLength(1)
      expect(upgraded.queue()).toEqual([])
    }
  })
})
