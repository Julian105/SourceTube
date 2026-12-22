import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { cleanSettings, downloadOptions, type DownloadOptions, type Settings } from '../shared/settings'
import { ChannelStore } from './channelStore'
import { PlaylistStore } from './playlists'
import type { HistoryEntry, LibraryVideo, VideoSummary } from '../shared/types'

export type StoredVideo =
  Omit<LibraryVideo, 'missing' | 'thumbnail' | 'live' | 'position' | 'watched' | 'watchedAt' | 'fromFeed' | 'folder' | 'keep'> & { folder?: string }

export interface QueuedDownload {
  video: VideoSummary
  options: DownloadOptions
  auto: boolean
  status: 'queued' | 'paused' | 'error'
  error: string | null
  retries: number
  retryAt: number | null
}

/**
 * Each entry upgrades the database by one version. Only ever add to the end:
 * changing an old entry has no effect on databases that already ran it.
 */
const MIGRATIONS = [
  // 1. "IF NOT EXISTS" because the very first version did not record its number.
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS videos (
     id TEXT PRIMARY KEY, title TEXT NOT NULL, channel TEXT NOT NULL, duration REAL, viewCount INTEGER,
     description TEXT NOT NULL, uploadDate TEXT, filePath TEXT NOT NULL, fileSize INTEGER NOT NULL,
     audioOnly INTEGER NOT NULL, downloadedAt INTEGER NOT NULL
   );`,
  // 2. The download queue survives restarts.
  `CREATE TABLE queue (
     position INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
     video TEXT NOT NULL, options TEXT NOT NULL, status TEXT NOT NULL, error TEXT
   );`,
  // 3. Kept apart from videos, so that a deleted video stays in the history.
  `CREATE TABLE history (
     id TEXT PRIMARY KEY, video TEXT NOT NULL, position REAL NOT NULL, watched INTEGER NOT NULL, watchedAt INTEGER NOT NULL
   );`,
  // 4. Subscriptions.
  `ALTER TABLE videos ADD COLUMN channelId TEXT NOT NULL DEFAULT '';
   CREATE TABLE channels (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, options TEXT NOT NULL, autoSince INTEGER NOT NULL, error TEXT
   );
   CREATE TABLE feed (
     id TEXT PRIMARY KEY, channelId TEXT NOT NULL, title TEXT NOT NULL, published INTEGER NOT NULL,
     short INTEGER NOT NULL, views INTEGER, decision TEXT
   );
   CREATE INDEX feed_by_channel ON feed (channelId, published);
   CREATE INDEX feed_by_date ON feed (published);`,
  // 5. Which videos auto-download fetched. Earlier ones count as chosen by hand, so they are never deleted automatically.
  `ALTER TABLE videos ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE queue ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;`,
  // 6. Failed automatic downloads are tried again.
  `ALTER TABLE queue ADD COLUMN retries INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE queue ADD COLUMN retryAt INTEGER;`,
  // 7. Files can be in a channel's folder. Empty for earlier videos, which are all directly in the download folder.
  `ALTER TABLE videos ADD COLUMN folder TEXT NOT NULL DEFAULT '';`,
  // 8. Own playlists. The first one cannot be deleted.
  `CREATE TABLE playlists (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);
   INSERT INTO playlists (id, name) VALUES (1, 'Watch later');
   CREATE TABLE playlist_videos (
     position INTEGER PRIMARY KEY AUTOINCREMENT, playlistId INTEGER NOT NULL, videoId TEXT NOT NULL, video TEXT NOT NULL,
     UNIQUE (playlistId, videoId)
   );`,
  // 9. Videos you marked to never be deleted automatically.
  `ALTER TABLE videos ADD COLUMN keep INTEGER NOT NULL DEFAULT 0;`,
  // 10. How long the videos in the feed are. Null: not looked up yet. 0: cannot be found out.
  `ALTER TABLE feed ADD COLUMN duration REAL;`
]

export class Database {
  private db: DatabaseSync
  readonly channels: ChannelStore
  readonly playlists: PlaylistStore

  constructor(path: string, private defaults: Settings) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.migrate()
    this.channels = new ChannelStore(this.db)
    this.playlists = new PlaylistStore(this.db)
  }

  private migrate(): void {
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as { user_version: number }
    if (version > MIGRATIONS.length) throw new Error('This library was made by a newer version of SourceTube.')
    for (let i = version; i < MIGRATIONS.length; i++) {
      this.db.exec('BEGIN')
      try {
        this.db.exec(MIGRATIONS[i]!)
        this.db.exec(`PRAGMA user_version = ${i + 1}; COMMIT`)
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    }
  }

  /** All of it, or nothing if it fails. */
  transaction<T>(action: () => T): T {
    this.db.exec('BEGIN')
    try {
      const result = action()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  settings(): Settings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
    return { ...this.defaults, ...cleanSettings(Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value)]))) }
  }

  saveSettings(patch: Partial<Settings>, now = Date.now()): void {
    const current = this.settings()
    const changed = (key: keyof Settings): boolean => patch[key] !== undefined && patch[key] !== current[key]
    patch = {
      ...patch,
      ...(changed('deleteWatchedDays') && { deleteWatchedSince: now }),
      ...(changed('deleteUnwatchedDays') && { deleteUnwatchedSince: now })
    }
    const save = this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    for (const [key, value] of Object.entries(patch)) save.run(key, JSON.stringify(value))
  }

  queue(): QueuedDownload[] {
    return this.db.prepare('SELECT * FROM queue ORDER BY position').all().map((row) => ({
      video: JSON.parse(row.video as string) as VideoSummary,
      // Downloads that waited through an update lack the newest options.
      options: { ...downloadOptions(this.defaults), ...(JSON.parse(row.options as string) as DownloadOptions) },
      auto: Boolean(row.auto),
      status: row.status as QueuedDownload['status'],
      error: row.error as string | null,
      retries: row.retries as number,
      retryAt: row.retryAt as number | null
    }))
  }

  saveQueued({ video, options, auto, status, error, retries, retryAt }: QueuedDownload): void {
    this.db.prepare(`
      INSERT INTO queue (id, video, options, auto, status, error, retries, retryAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET video = excluded.video, options = excluded.options, auto = excluded.auto, status = excluded.status, error = excluded.error,
        retries = excluded.retries, retryAt = excluded.retryAt
    `).run(video.id, JSON.stringify(video), JSON.stringify(options), auto ? 1 : 0, status, error, retries, retryAt)
  }

  removeQueued(id: string): void {
    this.db.prepare('DELETE FROM queue WHERE id = ?').run(id)
  }

  /** If the video is already there, it stays marked as it was. */
  addVideo(v: StoredVideo): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO videos
        (id, title, channel, duration, viewCount, description, uploadDate, filePath, fileSize, audioOnly, downloadedAt, channelId, auto, folder, keep)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT keep FROM videos WHERE id = ?), 0))
    `).run(v.id, v.title, v.channel, v.duration, v.viewCount, v.description, v.uploadDate,
      v.filePath, v.fileSize, v.audioOnly ? 1 : 0, v.downloadedAt, v.channelId ?? '', v.auto ? 1 : 0, v.folder ?? '', v.id)
  }

  setKeep(id: string, keep: boolean): void {
    this.db.prepare('UPDATE videos SET keep = ? WHERE id = ?').run(keep ? 1 : 0, id)
  }

  /** Whether you want this video to stay: it is marked, or in a playlist. */
  isKept(id: string): boolean {
    return Boolean(this.db.prepare('SELECT keep FROM videos WHERE id = ?').get(id)?.keep) || this.playlists.contains(id)
  }

  videos(): LibraryVideo[] {
    return this.db.prepare(`${SELECT_VIDEOS} ORDER BY downloadedAt DESC`).all().map(toVideo)
  }

  video(id: string): LibraryVideo | null {
    const row = this.db.prepare(`${SELECT_VIDEOS} WHERE videos.id = ?`).get(id)
    return row ? toVideo(row) : null
  }

  removeVideo(id: string): void {
    this.db.prepare('DELETE FROM videos WHERE id = ?').run(id)
  }

  setFilePath(id: string, filePath: string, folder: string): void {
    this.db.prepare('UPDATE videos SET filePath = ?, folder = ? WHERE id = ?').run(filePath, folder, id)
  }

  relink(id: string, filePath: string, folder: string, fileSize: number): void {
    this.db.prepare('UPDATE videos SET filePath = ?, folder = ?, fileSize = ? WHERE id = ?').run(filePath, folder, fileSize, id)
  }

  /** The newest entries first. A limit of -1 means all. */
  history(limit = 1000): HistoryEntry[] {
    return this.db.prepare('SELECT * FROM history ORDER BY watchedAt DESC LIMIT ?').all(limit).map((row) => ({
      video: JSON.parse(row.video as string) as VideoSummary,
      position: row.position as number,
      watched: Boolean(row.watched),
      watchedAt: row.watchedAt as number
    }))
  }

  saveHistory({ video, position, watched, watchedAt }: HistoryEntry): void {
    this.db.prepare('INSERT OR REPLACE INTO history (id, video, position, watched, watchedAt) VALUES (?, ?, ?, ?, ?)')
      .run(video.id, JSON.stringify(video), position, watched ? 1 : 0, watchedAt)
  }

  removeFromHistory(id: string): void {
    this.db.prepare('DELETE FROM history WHERE id = ?').run(id)
  }

  clearHistory(): void {
    this.db.exec('DELETE FROM history')
  }
}

const SELECT_VIDEOS = `SELECT videos.*, history.position, history.watched, history.watchedAt, feed.decision = 'feed' AS fromFeed
  FROM videos LEFT JOIN history ON history.id = videos.id LEFT JOIN feed ON feed.id = videos.id`

function toVideo(row: Record<string, unknown>): LibraryVideo {
  const stored = row as unknown as StoredVideo
  return {
    ...stored,
    folder: stored.folder || dirname(stored.filePath),
    audioOnly: Boolean(row.audioOnly),
    auto: Boolean(row.auto),
    fromFeed: Boolean(row.fromFeed),
    keep: Boolean(row.keep),
    position: (row.position as number | null) ?? 0,
    watched: Boolean(row.watched),
    live: false,
    thumbnail: `media://thumb/${stored.id}`,
    missing: !existsSync(stored.filePath)
  }
}
