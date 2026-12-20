import type { Settings } from '../../shared/settings'
import type { ChannelOptions, LibraryVideo } from '../../shared/types'
import { count } from './format'

const DAY = 24 * 3600_000

type Video = Pick<LibraryVideo, 'auto' | 'fromFeed' | 'keep' | 'watched' | 'watchedAt' | 'uploadDate' | 'downloadedAt'>
type Rules = Pick<Settings,
  'deleteWatchedDays' | 'deleteWatchedSince' | 'deleteUnwatchedDays' | 'deleteUnwatchedSince' | 'feedDownloads' | 'feedDelete'>

/**
 * When a downloaded video will be deleted by itself: in short, for its picture, and with all reasons.
 * The deleting is done in main/cleanWatched.ts, cleanUnwatched.ts, cleanFeed.ts and keepNewest.ts. A change there belongs here too.
 */
export function deletion(
  video: Video, settings: Rules,
  channel: Pick<ChannelOptions, 'auto' | 'keepNewest'> | null, playlists: string[], now = Date.now()
): { label: string; reason: string } {
  if (video.keep) return { label: 'Never delete', reason: 'Stays because you marked it. Right-click to change that.' }
  if (playlists.length) return { label: 'Auto delete off', reason: `Stays because it is in your playlist ${playlists.join(', ')}.` }
  const rules: { label: string; reason: string }[] = []

  const inDays = (from: number, since: number, days: number): string => {
    const left = Math.ceil((Math.max(from, since) + days * DAY - now) / DAY)
    return left > 0 ? `in ${count(left, 'day')}` : 'soon'
  }
  const { deleteWatchedDays: days, deleteUnwatchedDays } = settings
  if (days && video.watched && video.watchedAt) {
    const when = inDays(video.watchedAt, settings.deleteWatchedSince, days)
    rules.push({ label: `Auto delete ${when}`, reason: `You watched it, so it will be deleted ${when}.` })
  }
  if (deleteUnwatchedDays && video.auto && !video.watched) {
    const when = inDays(Math.max(video.downloadedAt, video.watchedAt ?? 0), settings.deleteUnwatchedSince, deleteUnwatchedDays)
    rules.push({ label: `Auto delete ${when} unless watched`, reason: `Will be deleted ${when} if you have not watched it to the end by then.` })
  }
  if (video.auto && video.fromFeed && settings.feedDownloads && settings.feedDelete) {
    const newer = count(settings.feedDownloads, 'newer video')
    rules.push({ label: `Auto delete after ${newer}`, reason: `Will be deleted once your feed has ${newer}, watched or not.` })
  }
  if (video.auto && channel?.auto && channel.keepNewest && video.uploadDate) {
    const newer = `${channel.keepNewest} newer`
    rules.push({
      label: `Auto delete if watched, after ${newer}`,
      reason: `Will be deleted once you watched it and there are ${newer} automatic downloads from this channel.`
    })
  }
  if (days && !video.watched) {
    const after = `${count(days, 'day')} after watching`
    rules.push({ label: `Auto delete ${after}`, reason: `Will be deleted ${after}.` })
  }
  return rules.length
    ? { label: rules[0]!.label, reason: rules.map((rule) => rule.reason).join(' ') }
    : { label: 'Auto delete off', reason: 'Stays until you delete it.' }
}
