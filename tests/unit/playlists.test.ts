import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { exportBackup, importBackup } from '../../src/main/backup'
import { CleanUnwatched } from '../../src/main/cleanUnwatched'
import { CleanWatched } from '../../src/main/cleanWatched'
import { Database } from '../../src/main/db'
import { WATCH_LATER } from '../../src/main/playlists'
import { defaultSettings, type Settings } from '../../src/shared/settings'
import type { LibraryVideo, VideoSummary } from '../../src/shared/types'

const dir = mkdtempSync(join(tmpdir(), 'sourcetube-playlists-'))
afterAll(() => rmSync(dir, { recursive: true }))
let n = 0
const fresh = (): Database => new Database(join(dir, `${++n}.db`), defaultSettings(dir))
const video = (id: string): VideoSummary => ({ id, title: `T ${id}`, channel: 'C', channelId: '', duration: 1, viewCount: 1, thumbnail: '', live: false })
const A = `UC${'a'.repeat(22)}`
const [one, two] = ['aaaaaaaaaa0', 'aaaaaaaaaa4']
let db: Database
beforeEach(() => { db = fresh() })

describe('own playlists', () => {
  const contents = (id: number): string[] => db.playlists.videos(id).map((v) => v.id)
  it('start with "Watch later", which always stays', () => {
    expect(db.playlists.list()).toEqual([{ id: WATCH_LATER, name: 'Watch later', videoIds: [] }])
    db.playlists.remove(WATCH_LATER)
    expect(db.playlists.list()).toHaveLength(1)
    expect(() => db.playlists.rename(WATCH_LATER, 'x')).toThrow()
  })
  it('keep videos in the order they were added, each once', () => {
    const id = db.playlists.create(' Music ')
    db.playlists.add(id, video('b'))
    db.playlists.add(id, video('a'))
    db.playlists.add(id, { ...video('b'), title: 'again' })
    expect(contents(id)).toEqual(['b', 'a'])
    expect(db.playlists.list()[1]).toEqual({ id, name: 'Music', videoIds: ['b', 'a'] })
    db.playlists.take(id, 'b')
    expect(contents(id)).toEqual(['a'])
    expect([db.playlists.contains('a'), db.playlists.contains('b')]).toEqual([true, false])
    db.playlists.remove(id)
    expect(db.playlists.contains('a')).toBe(false)
  })
  it('need a name of their own', () => {
    db.playlists.create('Music')
    for (const name of ['', '   ', 'music', 'Watch later']) expect(() => db.playlists.create(name)).toThrow()
    const other = db.playlists.create('Other')
    expect(() => db.playlists.rename(other, 'MUSIC')).toThrow('already')
    db.playlists.rename(other, 'other')
    expect(db.playlists.list().at(-1)!.name).toBe('other')
    expect(() => db.playlists.add(99, video('a'))).toThrow('no longer')
  })
  it('remember what a video is called, even without its file', () => {
    db.playlists.add(WATCH_LATER, { ...video('a'), thumbnail: 'media://thumb/a', filePath: '/secret' } as never)
    expect(db.playlists.videos(WATCH_LATER)[0]).toEqual({ ...video('a'), thumbnail: 'https://i.ytimg.com/vi/a/mqdefault.jpg' })
  })
})

describe('deleting watched videos after some days', () => {
  const DAY = 24 * 3600_000
  const NOW = 100 * DAY
  const saved = (id: string, watchedDaysAgo: number, extra: Partial<LibraryVideo> = {}): LibraryVideo => ({
    ...video(id), description: '', uploadDate: null, filePath: '/x', folder: '/', fileSize: 1, audioOnly: false, downloadedAt: 1, missing: false,
    position: 0, watched: true, watchedAt: NOW - watchedDaysAgo * DAY, ...extra
  })
  const run = async (videos: LibraryVideo[], settings: Partial<Settings>, needed = '', failing = ''): Promise<string[]> => {
    const removed: string[] = []
    await new CleanWatched({
      settings: () => ({ ...defaultSettings('/'), ...settings }), videos: () => videos, isNeeded: (id) => id === needed,
      remove: async (id) => {
        if (id === failing) throw new Error('in use')
        removed.push(id)
      }
    }).run(NOW)
    return removed
  }
  it('does nothing unless switched on', async () => {
    expect(await run([saved('a', 99)], {})).toEqual([])
  })
  it('deletes only what was watched to the end long enough ago', async () => {
    const videos = [saved('old', 8), saved('new', 6), saved('unfinished', 50, { watched: false, position: 9 }), saved('gone', 50, { missing: true }), saved('never', 50, { watched: false, watchedAt: null })]
    expect(await run(videos, { deleteWatchedDays: 7 })).toEqual(['old'])
  })
  it('counts from the day you switched it on, so nothing disappears at once', async () => {
    expect(await run([saved('old', 80)], { deleteWatchedDays: 7, deleteWatchedSince: NOW - 6 * DAY })).toEqual([])
    expect(await run([saved('old', 80)], { deleteWatchedDays: 7, deleteWatchedSince: NOW - 8 * DAY })).toEqual(['old'])
  })
  it('remembers by itself when it was switched on or changed', () => {
    const since = (patch: Partial<Settings>, now: number): number => {
      db.saveSettings(patch, now)
      return db.settings().deleteWatchedSince
    }
    expect([since({ deleteWatchedDays: 7 }, 5), since({ deleteWatchedDays: 7, theme: 'nord' }, 6), since({ deleteWatchedDays: 1 }, 7)]).toEqual([5, 5, 7])
  })
  it('spares what you watch or keep in a playlist, and goes on after a failure', async () => {
    const videos = ['a', 'b', 'c'].map((id) => saved(id, 50))
    expect(await run(videos, { deleteWatchedDays: 7 }, 'b')).toEqual(['a', 'c'])
    expect(await run(videos, { deleteWatchedDays: 7 }, '', 'a')).toEqual(['b', 'c'])
  })
})

describe('deleting unwatched automatic downloads after some days', () => {
  const DAY = 24 * 3600_000
  const NOW = 100 * DAY
  const saved = (id: string, daysAgo: number, extra: Partial<LibraryVideo> = {}): LibraryVideo =>
    ({ ...video(id), auto: true, downloadedAt: NOW - daysAgo * DAY, missing: false, position: 0, watched: false, watchedAt: null, ...extra }) as LibraryVideo
  const run = async (videos: LibraryVideo[], settings: Partial<Settings>, needed = '', failing = ''): Promise<string[]> => {
    const removed: string[] = []
    await new CleanUnwatched({
      settings: () => ({ ...defaultSettings('/'), ...settings }), videos: () => videos, isNeeded: (id) => id === needed,
      remove: async (id) => {
        if (id === failing) throw new Error('in use')
        removed.push(id)
      }
    }).run(NOW)
    return removed
  }
  it('does nothing unless switched on', async () => {
    expect(await run([saved('a', 99)], { deleteWatchedDays: 1 })).toEqual([])
  })
  it('deletes only old automatic downloads that were not watched to the end', async () => {
    const videos = [saved('old', 8), saved('new', 6), saved('mine', 50, { auto: false }), saved('watched', 50, { watched: true, watchedAt: 1 }), saved('gone', 50, { missing: true })]
    expect(await run(videos, { deleteUnwatchedDays: 7 })).toEqual(['old'])
  })
  it('gives a video you have started the full time again', async () => {
    const started = (daysAgo: number): LibraryVideo => saved('a', 50, { position: 9, watchedAt: NOW - daysAgo * DAY })
    expect(await run([started(6)], { deleteUnwatchedDays: 7 })).toEqual([])
    expect(await run([started(8)], { deleteUnwatchedDays: 7 })).toEqual(['a'])
  })
  it('counts from the day you switched it on', async () => {
    expect(await run([saved('a', 80)], { deleteUnwatchedDays: 7, deleteUnwatchedSince: NOW - 6 * DAY })).toEqual([])
    expect(await run([saved('a', 80)], { deleteUnwatchedDays: 7, deleteUnwatchedSince: NOW - 8 * DAY })).toEqual(['a'])
    db.saveSettings({ deleteUnwatchedDays: 7 }, 5)
    db.saveSettings({ deleteUnwatchedDays: 7, deleteWatchedDays: 1 }, 6)
    expect(db.settings()).toMatchObject({ deleteUnwatchedSince: 5, deleteWatchedSince: 6 })
  })
  it('spares what you watch or keep in a playlist, and goes on after a failure', async () => {
    const videos = ['a', 'b', 'c'].map((id) => saved(id, 50))
    expect(await run(videos, { deleteUnwatchedDays: 7 }, 'b')).toEqual(['a', 'c'])
    expect(await run(videos, { deleteUnwatchedDays: 7 }, '', 'a')).toEqual(['b', 'c'])
  })
})

describe('backup', () => {
  const fill = (): void => {
    db.channels.add(A, 'Blender')
    db.channels.update(A, { quality: '480', groups: ['Art'], auto: true })
    db.saveHistory({ video: video(one), position: 30, watched: false, watchedAt: 500 })
    db.playlists.add(WATCH_LATER, video(one))
    db.playlists.add(db.playlists.create('Music'), video(two))
    db.saveSettings({ theme: 'nord', quality: '1080', proxyUrl: 'socks5://me:secret@host:1', connection: 'proxy', cookiesFrom: 'firefox' })
  }
  it('brings everything to a new computer', () => {
    fill()
    const text = exportBackup(db)
    db = fresh()
    expect(importBackup(db, text, 9000)).toEqual({ channels: 1, history: 1, playlists: 2 })
    expect(db.channels.get(A)).toMatchObject({ name: 'Blender', quality: '480', groups: ['Art'], auto: true })
    expect(db.history()).toMatchObject([{ position: 30, watchedAt: 500, video: { id: one } }])
    expect(db.playlists.list().map(({ name, videoIds }) => [name, videoIds])).toEqual([['Watch later', [one]], ['Music', [two]]])
    expect(db.settings()).toMatchObject({ theme: 'nord', quality: '1080' })
    db.channels.saveFeed(A, 'Blender', [{ ...video('old'), published: 8999, short: false }, { ...video('new'), published: 9001, short: false }])
    expect(db.channels.candidates().map((c) => c.video.id)).toEqual(['new']) // Auto-download starts now, not in the past.
  })
  it('holds no passwords, and never changes how you are connected or where videos go', () => {
    fill()
    const text = exportBackup(db)
    expect(text).not.toMatch(/secret|socks5|firefox/)
    db = fresh()
    const sneaky = JSON.parse(text)
    Object.assign(sneaky.settings, { deleteUnwatchedDays: 7, deleteUnwatchedSince: 0, connection: 'direct', blockIfDown: false, folder: '/other', cookiesFrom: 'firefox', extraArgs: '--exec ls' })
    db.saveSettings({ connection: 'vpn' })
    importBackup(db, JSON.stringify(sneaky))
    importBackup(db, JSON.stringify(sneaky)) // Now with the same number of days already set.
    expect(db.settings().deleteUnwatchedSince).toBeGreaterThan(0) // From today, not from a day the file claims.
    expect(db.settings()).toMatchObject({ connection: 'vpn', blockIfDown: true, folder: dir, cookiesFrom: 'off', extraArgs: '' })
  })
  it('adds to what is there, where the newer history wins', () => {
    fill()
    const text = exportBackup(db)
    db.saveHistory({ video: video(one), position: 60, watched: false, watchedAt: 900 })
    db.playlists.add(WATCH_LATER, video(two))
    importBackup(db, text)
    importBackup(db, text)
    expect(db.history()).toMatchObject([{ position: 60 }])
    expect(db.playlists.list().map((list) => list.videoIds)).toEqual([[one, two], [two]])
  })
  it('is taken over completely or not at all', () => {
    expect(() => db.transaction(() => {
      db.playlists.create('Half')
      throw new Error('broken')
    })).toThrow('broken')
    expect(db.playlists.list()).toHaveLength(1)
    db.transaction(() => db.playlists.create('Whole'))
    expect(db.playlists.list()).toHaveLength(2)
  })
  it('refuses other files, and changes nothing if one is broken', () => {
    for (const text of ['', 'hello', '{}', '[]', 'null', '{"app":"SourceTube","version":99}']) expect(() => importBackup(db, text)).toThrow()
    fill()
    const broken = JSON.parse(exportBackup(db))
    broken.history.push({ video: { id: '../x' } }, null, { video: video(two), position: 'x', watchedAt: 1 })
    broken.channels.push({ id: 'nope' }, 5)
    db = fresh()
    expect(importBackup(db, JSON.stringify(broken))).toMatchObject({ channels: 1, history: 1 })
  })
})
