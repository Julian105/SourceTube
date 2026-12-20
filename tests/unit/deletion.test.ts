import { describe, expect, it } from 'vitest'
import { CleanFeed } from '../../src/main/cleanFeed'
import { CleanUnwatched } from '../../src/main/cleanUnwatched'
import { CleanWatched } from '../../src/main/cleanWatched'
import { KeepNewest } from '../../src/main/keepNewest'
import { deletion } from '../../src/renderer/src/deletion'
import { defaultSettings, type Settings } from '../../src/shared/settings'
import type { ChannelOptions, LibraryVideo } from '../../src/shared/types'

const DAY = 24 * 3600_000
const NOW = 1000 * DAY
const own = { auto: false, fromFeed: false, watched: false, watchedAt: null, downloadedAt: NOW, uploadDate: '2026-01-01' }
const feed = { ...own, auto: true, fromFeed: true }
const label = (video: object, settings: Partial<Settings> = {}, channel: object | null = null, playlists: string[] = []): string =>
  deletion({ ...own, ...video }, { ...defaultSettings('/'), ...settings }, channel as ChannelOptions | null, playlists, NOW).label

describe('what a picture says about deleting', () => {
  it('is off for your own downloads, and for everything while no rule is on', () => {
    expect(label(own)).toBe('Auto delete off')
    expect(label(own, { feedDownloads: 30, feedDelete: true }, { auto: true, keepNewest: 5 })).toBe('Auto delete off')
    expect(label(feed, { feedDownloads: 30 })).toBe('Auto delete off')
    expect(label(feed, { feedDelete: true })).toBe('Auto delete off')
  })
  it('says that a marked video stays, whatever the rules are', () => {
    const rules = { feedDownloads: 30, feedDelete: true, deleteWatchedDays: 7, deleteUnwatchedDays: 7 } as const
    expect(label({ ...feed, keep: true }, rules)).toBe('Never delete')
    expect(label({ ...feed, keep: true }, rules, null, ['Music'])).toBe('Never delete')
  })
  it('names the rule', () => {
    expect(label(feed, { feedDownloads: 30, feedDelete: true })).toBe('Auto delete after 30 newer videos')
    expect(label({ auto: true }, {}, { auto: true, keepNewest: 5 })).toBe('Auto delete if watched, after 5 newer')
    expect(label(own, { deleteWatchedDays: 7 })).toBe('Auto delete 7 days after watching')
  })
  it('counts the days down, from when the setting was switched on at the earliest', () => {
    const watched = (daysAgo: number): object => ({ watched: true, watchedAt: NOW - daysAgo * DAY })
    expect(label(watched(5), { deleteWatchedDays: 7 })).toBe('Auto delete in 2 days')
    expect(label(watched(6.5), { deleteWatchedDays: 7 })).toBe('Auto delete in 1 day')
    expect(label(watched(50), { deleteWatchedDays: 7 })).toBe('Auto delete soon')
    expect(label(watched(50), { deleteWatchedDays: 7, deleteWatchedSince: NOW - DAY })).toBe('Auto delete in 6 days')
  })
  it('counts down for automatic downloads you have not watched', () => {
    const settings = { deleteUnwatchedDays: 7 } as const
    expect(label({ auto: true, downloadedAt: NOW - 5 * DAY }, settings)).toBe('Auto delete in 2 days unless watched')
    expect(label({ auto: true, downloadedAt: NOW - 50 * DAY, watchedAt: NOW - DAY }, settings)).toBe('Auto delete in 6 days unless watched')
    expect(label({ auto: true, watched: true, watchedAt: NOW }, settings)).toBe('Auto delete off')
    expect(label(own, settings)).toBe('Auto delete off')
  })
  it('is off in a playlist, and says which', () => {
    expect(label(feed, { feedDownloads: 30, feedDelete: true, deleteWatchedDays: 1 }, null, ['Music'])).toBe('Auto delete off')
    expect(deletion(feed, defaultSettings('/'), null, ['Music']).reason).toContain('Music')
  })
  it('gives every reason if there are several', () => {
    const { reason } = deletion(feed, { ...defaultSettings('/'), feedDownloads: 30, feedDelete: true, deleteWatchedDays: 7 }, null, [], NOW)
    expect(reason).toMatch(/30 newer.*7 days after/)
  })

  it('agrees with what is really deleted, in every combination', async () => {
    const bits = Array.from({ length: 2 ** 9 }, (_, i) => Array.from({ length: 9 }, (_, bit) => Boolean(i & (1 << bit))))
    for (const [auto, fromFeed, feedDelete, feedOn, days, channelAuto, keep, listed, unwatched] of bits) {
      const settings: Settings = { ...defaultSettings('/'), feedDelete: feedDelete!, feedDownloads: feedOn ? 5 : 0, deleteWatchedDays: days ? 7 : 0, deleteUnwatchedDays: unwatched ? 7 : 0 }
      const channel = { auto: channelAuto, keepNewest: keep ? 1 : 0 } as ChannelOptions
      const says = label({ auto, fromFeed }, settings, channel, listed ? ['x'] : [])
      // Much later, when it has been watched and many newer ones have come out.
      const video = { ...own, id: 'old', channelId: 'UC', auto, fromFeed, missing: false, watched: true, watchedAt: NOW, downloadedAt: 1 } as unknown as LibraryVideo
      const newer = { ...video, id: 'new', auto: true, watched: false, uploadDate: '2026-02-02' }
      const removed: string[] = []
      const common = { settings: () => settings, videos: () => [video, newer], isNeeded: () => listed!, remove: async (id: string) => void removed.push(id) }
      await new CleanFeed({ ...common, video: () => video, droppedOut: () => (fromFeed ? ['old'] : []) }).run()
      await new CleanWatched(common).run(NOW + 100 * DAY)
      await new CleanUnwatched({ ...common, videos: () => [{ ...video, watched: false }] }).run(NOW + 100 * DAY) // Or it was never watched.
      await new KeepNewest({ ...common, channel: () => channel }).run('UC')
      expect([says !== 'Auto delete off', JSON.stringify({ auto, fromFeed, settings, channel, listed })])
        .toEqual([removed.includes('old'), expect.any(String)])
    }
  })
})
