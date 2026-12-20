import { describe, expect, it } from 'vitest'
import { nextSize, pictureFor } from '../../src/renderer/src/videoSize'
import { cleanSettings, defaultSettings, VIDEO_SIZES } from '../../src/shared/settings'
import { thumbnailUrl } from '../../src/shared/videoId'

describe('size of videos in lists', () => {
  it('goes through all sizes and stops at both ends', () => {
    const seen = [VIDEO_SIZES[0] as (typeof VIDEO_SIZES)[number]]
    for (let next = nextSize(seen[0]!, 1); next; next = nextSize(next, 1)) seen.push(next)
    expect(seen).toEqual([...VIDEO_SIZES])
    expect(nextSize(VIDEO_SIZES[1], -1)).toBe(VIDEO_SIZES[0])
    expect(nextSize(VIDEO_SIZES[0], -1)).toBeNull()
  })
  it('can be saved, and is as before unless you change it', () => {
    expect(defaultSettings('/v').videoSize).toBe(220)
    expect(cleanSettings({ videoSize: 400 })).toEqual({ videoSize: 400 })
    expect(cleanSettings({ videoSize: 5 })).toEqual({})
  })
  it('uses a sharper picture for large videos, but leaves other pictures alone', () => {
    const url = thumbnailUrl('jNQXAC9IVRw')
    expect(pictureFor(url, 220)).toBe(url)
    expect(pictureFor(url, 300)).toBe('https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg')
    expect(pictureFor('media://thumb/jNQXAC9IVRw', 520)).toBe('media://thumb/jNQXAC9IVRw')
  })
})
