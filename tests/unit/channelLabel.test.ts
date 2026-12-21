import { describe, expect, it } from 'vitest'
import { channelLabel } from '../../src/renderer/src/channelLabel'
import type { Settings } from '../../src/shared/settings'

const plain = { auto: false, neverDownload: false, skipShorts: true, maxMinutes: 0, keepNewest: 0 }
type Rules = Pick<Settings, 'feedDownloads' | 'feedDelete'>
const off: Rules = { feedDownloads: 0, feedDelete: false }
const feed: Rules = { feedDownloads: 30, feedDelete: true }
const label = (channel: Partial<typeof plain>, settings = off): string => channelLabel({ ...plain, ...channel }, settings).label
const reason = (channel: Partial<typeof plain>, settings = off): string => channelLabel({ ...plain, ...channel }, settings).reason

describe('what a channel picture says about downloading', () => {
  it('says when nothing is downloaded by itself', () => {
    expect(label({})).toBe('Auto download off')
  })
  it('puts "never" above everything else', () => {
    expect(label({ neverDownload: true, auto: true, keepNewest: 5 }, feed)).toBe('Never download')
    expect(reason({ neverDownload: true })).toContain('download button still works')
  })
  it('puts the channel\'s own automatic download above the newest of the feed', () => {
    expect(label({ auto: true }, feed)).toBe('Auto download')
    expect(label({ auto: true, keepNewest: 5 }, feed)).toBe('Auto download, newest 5')
  })
  it('explains the channel\'s limits', () => {
    expect(reason({ auto: true })).toBe('New videos are downloaded by themselves, without Shorts.')
    expect(reason({ auto: true, skipShorts: false })).toBe('New videos are downloaded by themselves.')
    expect(reason({ auto: true, maxMinutes: 20, keepNewest: 3 })).toBe(
      'New videos are downloaded by themselves, without Shorts and up to 20 minutes long. Ones you watched are deleted once there are 3 newer.')
  })
  it('names the newest of the feed, and whether they are deleted again', () => {
    expect(label({}, feed)).toBe('Auto download if in 30 newest')
    expect(reason({}, feed)).toBe('Its videos are downloaded while they are among the 30 newest of your feed, and deleted once they no longer are.')
    expect(reason({}, { feedDownloads: 10, feedDelete: false } as Rules)).toBe('Its videos are downloaded while they are among the 10 newest of your feed.')
  })
})
