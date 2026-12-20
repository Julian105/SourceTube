import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Database } from '../../src/main/db'
import { Library } from '../../src/main/library'
import { parseFileName } from '../../src/main/scan'
import { defaultSettings } from '../../src/shared/settings'
import type { MoveState } from '../../src/shared/types'

const root = mkdtempSync(join(tmpdir(), 'sourcetube-library-'))
const otherDrive = existsSync('/dev/shm') ? mkdtempSync('/dev/shm/sourcetube-library-') : null
afterAll(() => [root, otherDrive].forEach((dir) => dir && rmSync(dir, { recursive: true })))

let n = 0
let dir: string
let db: Database
let library: Library
let moves: MoveState[]
let lookUps: string[]
let offline: boolean

function add(id: string, folder = join(dir, 'old')): string {
  mkdirSync(folder, { recursive: true })
  const filePath = join(folder, `${id}.mp4`)
  writeFileSync(filePath, `content of ${id}`)
  db.addVideo({
    id, title: id, channel: 'c', duration: 100, viewCount: 1, description: '', uploadDate: null,
    filePath, fileSize: 1, audioOnly: false, downloadedAt: ++n
  })
  return filePath
}

beforeEach(() => {
  dir = join(root, String(++n))
  mkdirSync(dir)
  db = new Database(join(dir, 'x.db'), defaultSettings(dir))
  moves = []
  lookUps = []
  offline = false
  library = new Library(db, {
    lookUp: async (id) => {
      lookUps.push(id)
      if (offline) throw new Error('offline')
      return {
        id, title: `Real ${id}`, channel: 'Channel', duration: 5, viewCount: 1, thumbnail: '', live: false,
        description: 'd', uploadDate: null
      }
    },
    saveThumbnail: async () => {},
    removeThumbnail: async () => {}, onChange: () => {}, onMove: (state) => moves.push(state)
  })
})

describe('library', () => {
  it('deletes only the chosen file', async () => {
    const a = add('a')
    const b = add('b')
    await library.remove('a')
    expect([existsSync(a), existsSync(b)]).toEqual([false, true])
    expect(db.videos().map((v) => v.id)).toEqual(['b'])
  })
  it('remembers which videos are never deleted automatically, also after downloading one again', async () => {
    add('a')
    add('b')
    expect([db.video('a')!.keep, db.isKept('a')]).toEqual([false, false])
    library.setKeep('a', true)
    expect([db.video('a')!.keep, db.isKept('a'), db.isKept('b')]).toEqual([true, true, false])
    add('a')
    expect(db.isKept('a')).toBe(true)
    library.setKeep('a', false)
    expect(db.isKept('a')).toBe(false)
    db.playlists.add(1, db.video('b')!)
    expect([db.isKept('b'), db.isKept('unknown')]).toEqual([true, false])
  })
  it('lets you delete a marked video yourself, which also forgets the mark', async () => {
    const file = add('a')
    library.setKeep('a', true)
    await library.remove('a')
    expect(existsSync(file)).toBe(false)
    add('a')
    expect(db.isKept('a')).toBe(false)
  })
  it('forgets missing videos only', () => {
    rmSync(add('a'))
    add('b')
    library.forgetMissing()
    expect(db.videos().map((v) => v.id)).toEqual(['b'])
  })
  it('remembers the position, and starts over once watched', () => {
    add('a')
    library.saveProgress('a', 40, 100)
    expect(db.video('a')).toMatchObject({ position: 40, watched: false })
    library.saveProgress('a', 97, 100)
    expect(db.video('a')).toMatchObject({ position: 0, watched: true })
    library.saveProgress('unknown', 5, 100)
    library.saveProgress('a', NaN, NaN)
    expect(db.history()).toHaveLength(1)
  })
  it('still counts as watched after just looking in again', () => {
    add('a')
    library.saveProgress('a', 97, 100)
    library.saveProgress('a', 2, 100)
    expect(db.video('a')).toMatchObject({ position: 0, watched: true })
    library.saveProgress('a', 30, 100) // Really watching it again.
    expect(db.video('a')).toMatchObject({ position: 30, watched: false })
  })
  it('keeps history after deleting, so a new download continues', async () => {
    add('a')
    library.saveProgress('a', 40, 100)
    await library.remove('a')
    expect(db.history()[0]).toMatchObject({ video: { id: 'a' }, position: 40 })
    add('a')
    expect(db.video('a')!.position).toBe(40)
  })
})

describe('moving', () => {
  const check = async (to: string): Promise<void> => {
    add('a')
    add('b')
    const elsewhere = add('c', join(dir, 'elsewhere'))
    mkdirSync(to, { recursive: true })
    writeFileSync(join(to, 'a.mp4'), 'someone else\'s file')
    await library.move(join(dir, 'old'), to)
    expect(moves.at(-1)).toEqual({ running: false, done: 2, total: 2, error: null })
    expect(readFileSync(db.video('a')!.filePath, 'utf8')).toBe('content of a')
    expect(db.video('a')!.filePath).toBe(join(to, 'a (2).mp4'))
    expect(readFileSync(join(to, 'a.mp4'), 'utf8')).toBe('someone else\'s file')
    expect(readdirSync(join(dir, 'old'))).toEqual([])
    expect(readdirSync(to).sort()).toEqual(['a (2).mp4', 'a.mp4', 'b.mp4'])
    expect(existsSync(elsewhere)).toBe(true)
  }
  it('moves within a drive without overwriting anything', () => check(join(dir, 'new')))
  it.skipIf(!otherDrive || statSync(otherDrive).dev === statSync(root).dev)('moves to another drive', () =>
    check(join(otherDrive!, 'new')))
  it('keeps channel folders, and removes them once empty', async () => {
    const old = join(dir, 'old')
    const put = (id: string): string => {
      const path = add(id, join(old, 'Channel'))
      db.setFilePath(id, path, old)
      return path
    }
    put('a')
    put('b')
    add('c', old)
    const to = join(dir, 'new')
    await library.move(old, to)
    expect(moves.at(-1)).toMatchObject({ done: 3, error: null })
    expect(db.video('a')).toMatchObject({ filePath: join(to, 'Channel', 'a.mp4'), folder: to, missing: false })
    expect(db.video('c')!.filePath).toBe(join(to, 'c.mp4'))
    expect(readdirSync(old)).toEqual([])
    await library.remove('a')
    expect(readdirSync(to).sort()).toEqual(['Channel', 'c.mp4'])
    await library.remove('b')
    expect(readdirSync(to)).toEqual(['c.mp4'])
    await library.remove('c')
    expect(existsSync(to)).toBe(true)
  })
  it('moves even if a scan is failing at the same time, and only once', async () => {
    add('a')
    const to = join(dir, 'new')
    const scan = library.scan(join(dir, 'nope')).catch((error: Error) => error.message)
    await Promise.all([library.move(join(dir, 'old'), to), library.move(join(dir, 'old'), to)])
    expect(await scan).toMatch(/cannot be read/)
    expect(moves.filter((state) => !state.running)).toEqual([{ running: false, done: 1, total: 1, error: null }])
    expect(readdirSync(to)).toEqual(['a.mp4'])
  })
  it('keeps the originals if the new folder cannot be used', async () => {
    const a = add('a')
    await library.move(join(dir, 'old'), '/proc/nope')
    expect(moves.at(-1)).toMatchObject({ running: false, done: 0 })
    expect(moves.at(-1)!.error).toBeTruthy()
    expect(existsSync(a)).toBe(true)
  })
})

describe('scanning', () => {
  const A = 'aqz-KE-bpKQ'
  const B = 'jNQXAC9IVRw'
  const put = (path: string): string => {
    const full = join(dir, 'videos', path)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, 'x')
    return full
  }
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

  it('recognises its own file names', () => {
    expect(parseFileName(`A [live] title [${A}].mp4`)).toEqual({ id: A, title: 'A [live] title', audioOnly: false })
    expect(parseFileName(`T [${A}] (2).mp3`)).toEqual({ id: A, title: 'T', audioOnly: true })
    for (const name of ['holiday.mp4', `T [${A}].txt`, 'Film [x264-GROUPS].mkv']) expect(parseFileName(name)).toBeNull()
  })
  it('adds unknown videos, finds moved ones, and leaves the rest alone', async () => {
    const moved = put(`sub/folder/Renamed [${B}].mp4`)
    db.addVideo({
      id: B, title: 'Zoo', channel: 'jawed', duration: 19, viewCount: 1, description: '', uploadDate: null,
      filePath: '/gone.mp4', fileSize: 9, audioOnly: false, downloadedAt: 1
    })
    put(`Bunny [${A}].mp4`)
    put('holiday.mp4')
    put(`.incomplete/x/Half [${'a'.repeat(10)}A].mp4`)
    expect(await library.scan(join(dir, 'videos'))).toEqual({ added: 1, relinked: 1, unrecognised: 1 })
    expect(db.video(B)).toMatchObject({ title: 'Zoo', filePath: moved, missing: false })
    await settle()
    expect(lookUps).toEqual([A])
    expect(db.video(A)).toMatchObject({ title: `Real ${A}`, channel: 'Channel', description: 'd', fileSize: 1 })
    expect(await library.scan(join(dir, 'videos'))).toEqual({ added: 0, relinked: 0, unrecognised: 1 })
  })
  it('works offline, and completes the details at a later scan', async () => {
    put(`Bunny [${A}].mp4`)
    offline = true
    await library.scan(join(dir, 'videos'))
    await settle()
    expect(db.video(A)).toMatchObject({ title: 'Bunny', channel: '' })
    offline = false
    await library.scan(join(dir, 'videos'))
    await settle()
    expect(db.video(A)!.channel).toBe('Channel')
  })
  it('explains when the folder is not there', async () => {
    await expect(library.scan(join(dir, 'nope'))).rejects.toThrow(/cannot be read/)
  })
})
