import { describe, expect, it } from 'vitest'
import type { QueuedDownload, StoredVideo } from '../../src/main/db'
import { Queue } from '../../src/main/queue'
import { defaultSettings, downloadOptions } from '../../src/shared/settings'

const options = downloadOptions(defaultSettings('/tmp/sourcetube-does-not-exist'))
const IDS = ['a', 'b', 'c', 'd', 'e', 'f']
const PARALLEL = 2

/** Repeatable random numbers, so a failure can be replayed from its seed. */
function random(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return Math.floor((state / 2_147_483_648) * below)
  }
}
const pauseFor = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function storm(seed: number): Promise<void> {
  const pick = random(seed)
  const saved = new Map<string, QueuedDownload>()
  const running = new Map<string, { finish(): void; fail(): void }>()
  const finished: string[] = []
  let online = true
  const queue = new Queue({
    store: { queue: () => [], saveQueued: (item) => saved.set(item.video.id, item), removeQueued: (id) => saved.delete(id) },
    startJob(id, _options, report) {
      expect(running.has(id), `${id} was started twice`).toBe(false)
      const { promise, resolve, reject } = Promise.withResolvers<StoredVideo>()
      // Like a real process, it takes a moment to end.
      const end = (action: () => void): void => void setTimeout(() => {
        if (running.get(id) === job) running.delete(id) // Not its successor.
        action()
      }, pick(3))
      const job = {
        finish: () => end(() => resolve({ id } as StoredVideo)),
        fail: () => end(() => reject(new Error('failed')))
      }
      running.set(id, job)
      setTimeout(() => running.get(id) === job && report({}, true), pick(6)) // Reaches the finishing stage.
      expect(running.size).toBeLessThanOrEqual(PARALLEL)
      return { done: promise, stop: () => end(() => reject(new Error('stopped'))) }
    },
    parallel: () => PARALLEL,
    online: () => online,
    onChange: () => {},
    onFinished: async (video) => {
      await pauseFor(pick(2))
      finished.push(video.id)
    }
  })
  const work: Promise<void>[] = []
  for (let i = 0; i < 120; i++) {
    const id = IDS[pick(IDS.length)]!
    const action = pick(9)
    if (action <= 1) queue.add({ id, title: id, channel: '', duration: 1, viewCount: 1, thumbnail: '', live: false }, options, pick(2) === 0)
    else if (action === 2) work.push(queue.pause(id))
    else if (action === 3) queue.resume(id)
    else if (action === 4) work.push(queue.cancel(id))
    else if (action === 5) running.get(id)?.finish()
    else if (action === 6) running.get(id)?.fail()
    else if (action === 7) queue.retry(id)
    else {
      online = !online
      if (online) queue.next()
      else work.push(queue.restartRunning())
    }
    if (pick(3) === 0) await pauseFor(pick(3))
  }
  // Calm down: everything that is left has to be able to finish.
  online = true
  await Promise.all(work)
  for (let round = 0; round < 60 && queue.list().length; round++) {
    for (const { video } of queue.list()) queue.resume(video.id)
    queue.next()
    for (const job of running.values()) job.finish()
    await pauseFor(4)
  }
  expect(queue.list().map((state) => `${state.video.id}:${state.status}`), 'stuck').toEqual([])
  expect([...saved.keys()], 'left in the database').toEqual([])
  expect(running.size).toBe(0)
  queue.close()
}

describe('queue under random use', () => {
  it('never starts too many, never starts one twice, and never gets stuck', async () => {
    const seeds = Array.from({ length: 150 }, (_, i) => i + 1)
    await Promise.all(seeds.map((seed) => storm(seed).catch((error: Error) => {
      throw new Error(`seed ${seed}: ${error.message}`, { cause: error })
    })))
  }, 30_000)
})
