import { isChannelId } from '../shared/channel'
import { cleanSettings, type Settings } from '../shared/settings'
import type { BackupResult, VideoSummary } from '../shared/types'
import { isVideoId, thumbnailUrl } from '../shared/videoId'
import { cleanChannelOptions } from './channelStore'
import type { Database } from './db'
import { WATCH_LATER } from './playlists'

const APP = 'SourceTube'
const VERSION = 1

/** These belong to one computer, may hold passwords, or protect your privacy. A file must not change them. */
const LEFT_OUT: (keyof Settings)[] = [
  'folder', 'connection', 'torAddress', 'vpnInterface', 'proxyUrl', 'blockIfDown', 'cookiesFrom', 'extraArgs', 'deleteWatchedSince', 'deleteUnwatchedSince'
]
const portable = (settings: Partial<Settings>): Partial<Settings> =>
  Object.fromEntries(Object.entries(settings).filter(([key]) => !LEFT_OUT.includes(key as keyof Settings)))

/** Everything except the videos themselves. */
export function exportBackup(db: Database): string {
  return JSON.stringify({
    app: APP, version: VERSION, settings: portable(db.settings()),
    channels: db.channels.list().map(({ error: _, ...channel }) => channel),
    playlists: db.playlists.list().map(({ id, name }) => ({ name, watchLater: id === WATCH_LATER, videos: db.playlists.videos(id) })),
    history: db.history(-1)
  }, null, 1)
}

type Json = Record<string, any>
const items = (value: unknown): Json[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : [])
const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** Only the parts of a video that are known to be safe. */
export function cleanVideo(value: Json | undefined): VideoSummary | null {
  if (!isVideoId(value?.id)) return null
  return {
    id: value.id, title: String(value.title ?? ''), channel: String(value.channel ?? ''), channelId: isChannelId(value.channelId) ? value.channelId : '',
    duration: number(value.duration), viewCount: number(value.viewCount), live: value.live === true, thumbnail: thumbnailUrl(value.id)
  }
}

/** Adds what is in the file to what is already here. */
export function importBackup(db: Database, text: string, now = Date.now()): BackupResult {
  let data: Json | null = null
  try {
    data = JSON.parse(text)
  } catch {
    // Reported below.
  }
  if (data?.app !== APP) throw new Error('This is not a backup made by SourceTube.')
  if (data.version > VERSION) throw new Error('This backup was made by a newer version of SourceTube.')
  const { settings, channels, playlists, history } = data
  return db.transaction(() => {
    const result: BackupResult = { channels: 0, history: 0, playlists: 0 }
    db.saveSettings(portable(cleanSettings(settings)), now)
    for (const channel of items(channels)) {
      if (!isChannelId(channel.id) || !db.channels.add(channel.id, String(channel.name ?? ''))) continue
      db.channels.update(channel.id, cleanChannelOptions(channel), now)
      result.channels++
    }
    for (const list of items(playlists)) {
      const name = String(list.name ?? '').trim().slice(0, 80)
      const known = db.playlists.list().find((other) => (list.watchLater ? other.id === WATCH_LATER : other.name.toLowerCase() === name.toLowerCase()))
      if (!known && !name) continue
      const id = known?.id ?? db.playlists.create(name)
      for (const entry of items(list.videos)) {
        const found = cleanVideo(entry)
        if (found) db.playlists.add(id, found)
      }
      result.playlists++
    }
    const seen = new Map(db.history(-1).map((entry) => [entry.video.id, entry.watchedAt]))
    for (const entry of items(history)) {
      const found = cleanVideo(entry.video)
      const [position, watchedAt] = [number(entry.position), number(entry.watchedAt)]
      if (!found || position === null || watchedAt === null || watchedAt <= (seen.get(found.id) ?? -1)) continue
      db.saveHistory({ video: found, position, watched: entry.watched === true, watchedAt })
      result.history++
    }
    return result
  })
}
