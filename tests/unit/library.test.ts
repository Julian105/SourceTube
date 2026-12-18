import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Database } from '../../src/main/db'
import { Library } from '../../src/main/library'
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
  library = new Library(db, { removeThumbnail: async () => {}, onChange: () => {}, onMove: (state) => moves.push(state) })
})

describe('library', () => {
  it('deletes only the chosen file', async () => {
    const a = add('a')
    const b = add('b')
    await library.remove('a')
    expect([existsSync(a), existsSync(b)]).toEqual([false, true])
    expect(db.videos().map((v) => v.id)).toEqual(['b'])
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
  it('keeps the originals if the new folder cannot be used', async () => {
    const a = add('a')
    await library.move(join(dir, 'old'), '/proc/nope')
    expect(moves.at(-1)).toMatchObject({ running: false, done: 0 })
    expect(moves.at(-1)!.error).toBeTruthy()
    expect(existsSync(a)).toBe(true)
  })
})
