import { describe, expect, it } from 'vitest'
import { isLong } from '../../src/renderer/src/description'

describe('a description', () => {
  it('can be collapsed only if that hides something', () => {
    expect(['', 'One line', 'a\nb\nc', 'a\nb\nc\n\n\n'].map(isLong)).toEqual([false, false, false, false])
    expect(isLong('a\nb\nc\nd')).toBe(true)
    expect(isLong('a\n\n\nd')).toBe(true)
  })
  it('counts a long line as several', () => {
    expect([isLong('x'.repeat(420)), isLong('x'.repeat(421))]).toEqual([false, true])
  })
})
