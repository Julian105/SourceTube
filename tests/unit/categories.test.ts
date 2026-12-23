import { describe, expect, it } from 'vitest'
import { categorise, categoryTabs, categoryToShow } from '../../src/renderer/src/categories'
import type { LibraryVideo } from '../../src/shared/types'

const video = (id: string, auto?: boolean): LibraryVideo => ({ id, auto }) as LibraryVideo
const mine = video('mine', false)
const old = video('old') // From before this was stored.
const auto = video('auto', true)

describe('the two parts of the library', () => {
  it('hold every video once, in the same order', () => {
    expect(categorise([old, auto, mine])).toEqual({ manual: [old, mine], auto: [auto] })
  })
  it('say how many videos they have', () => {
    expect(categoryTabs(categorise([old, auto, mine]))).toEqual([['manual', 'Downloaded by you (2)'], ['auto', 'Downloaded automatically (1)']])
  })
  it('start with your own downloads, unless there are only automatic ones', () => {
    expect(categoryToShow(null, categorise([mine, auto]))).toBe('manual')
    expect(categoryToShow(null, categorise([auto]))).toBe('auto')
    expect(categoryToShow(null, categorise([]))).toBe('manual')
  })
  it('stay where you are, even when the last video there was deleted', () => {
    expect(categoryToShow('manual', categorise([auto]))).toBe('manual')
    expect(categoryToShow('auto', categorise([mine]))).toBe('auto')
  })
})
