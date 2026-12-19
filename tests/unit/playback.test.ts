import { beforeEach, describe, expect, it } from 'vitest'
import { currentChapter, parseSpeed, speedKey, WatchProgress } from '../../src/renderer/src/playback'

describe('playback speed', () => {
  it('accepts what was saved, and falls back to normal speed', () => {
    expect(['1.5', '0.25', '4', null, '', 'fast', '0', '-1', '99'].map(parseSpeed)).toEqual([1.5, 0.25, 4, 1, 1, 1, 1, 1, 1])
  })
})

describe('speed for each channel', () => {
  it('is kept apart only if you want that and the channel is known', () => {
    expect([speedKey(false, 'UC1'), speedKey(true, 'UC1'), speedKey(true, ''), speedKey(true, undefined)]).toEqual(['speed', 'speed:UC1', 'speed', 'speed'])
  })
})

describe('chapters', () => {
  const chapters = [{ start: 0, title: 'a' }, { start: 10, title: 'b' }, { start: 20, title: 'c' }]
  it('finds the one that is playing', () => {
    expect([0, 9.9, 10, 500].map((time) => currentChapter(chapters, time))).toEqual([0, 0, 1, 2])
    expect(currentChapter([{ start: 5, title: 'late' }], 2)).toBe(-1)
  })
})

describe('remembering the position', () => {
  let saved: number[]
  let progress: WatchProgress
  beforeEach(() => {
    saved = []
    progress = new WatchProgress(0, async (position) => void saved.push(position))
  })
  const play = (from: number, to: number, loop: boolean, duration = 100): void => {
    for (let time = from; time <= to; time++) progress.tick(time, duration, loop)
  }

  it('saves every five seconds, and at once when asked', async () => {
    play(0, 11, false)
    expect(saved).toEqual([5, 10])
    await progress.save(12, 100)
    expect(saved).toEqual([5, 10, 12])
  })
  it('saves nothing without a length, or before the video has really started', async () => {
    await progress.save(50, NaN)
    await progress.save(0.5, 100)
    expect(saved).toEqual([])
  })
  it('counts a repeating video as finished, and not as started anew', async () => {
    play(0, 99, true)
    saved = []
    play(0, 60, true)
    await progress.save(60, 100)
    expect(saved).toEqual([100])
  })
  it('notices the repetition of very short videos too', () => {
    for (const time of [0, 0.6, 1.2, 0.1, 0.7]) progress.tick(time, 2, true)
    expect(saved).toEqual([2])
  })
  it('treats jumping back as watching on, unless the end was reached while repeating', () => {
    play(0, 50, true)
    play(10, 20, true)
    play(99, 99, false)
    play(0, 5, false)
    expect(saved).not.toContain(100)
    expect(saved.at(-1)).toBeLessThan(10)
  })
})
