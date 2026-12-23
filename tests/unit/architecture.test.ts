import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const project = join(import.meta.dirname, '../..')
const draw = (...args: string[]): string =>
  spawnSync(process.execPath, [join(project, 'scripts/architecture.mjs'), ...args], { encoding: 'utf8' }).stderr

describe('the drawing of the code, architecture.svg', () => {
  let copy: string
  beforeEach(() => {
    copy = mkdtempSync(join(tmpdir(), 'sourcetube-drawing-'))
    cpSync(join(project, 'src'), join(copy, 'src'), { recursive: true })
    draw(copy)
  })
  afterEach(() => rmSync(copy, { recursive: true }))

  it('is up to date. If not, run: npm run architecture', () => {
    expect(draw('--check')).toBe('')
  })
  it('counts as out of date once the code has changed noticeably', () => {
    expect(draw('--check', copy)).toBe('')
    appendFileSync(join(copy, 'src/main/db.ts'), '\n'.repeat(200))
    expect(draw('--check', copy)).toContain('out of date')
  })
  it('asks for a description of new files, and notices removed ones', () => {
    writeFileSync(join(copy, 'src/main/brandNew.ts'), '')
    expect(draw('--check', copy)).toContain('src/main/brandNew.ts')
    rmSync(join(copy, 'src/main/brandNew.ts'))
    rmSync(join(copy, 'src/main/tray.ts'))
    expect(draw('--check', copy)).toContain('src/main/tray.ts no longer exists')
  })
})
