import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { cleanSettings, type DownloadOptions, type Settings } from '../shared/settings'
import type { LibraryVideo, VideoSummary } from '../shared/types'

export type StoredVideo = Omit<LibraryVideo, 'missing' | 'thumbnail' | 'live'>

export interface QueuedDownload {
  video: VideoSummary
  options: DownloadOptions
  status: 'queued' | 'paused' | 'error'
  error: string | null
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
   );`
]

export class Database {
  private db: DatabaseSync

  constructor(path: string, private defaults: Settings) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.migrate()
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

  settings(): Settings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
    return { ...this.defaults, ...cleanSettings(Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value)]))) }
  }

  saveSettings(patch: Partial<Settings>): void {
    const save = this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    for (const [key, value] of Object.entries(patch)) save.run(key, JSON.stringify(value))
  }

  queue(): QueuedDownload[] {
    return this.db.prepare('SELECT * FROM queue ORDER BY position').all().map((row) => ({
      video: JSON.parse(row.video as string) as VideoSummary,
      options: JSON.parse(row.options as string) as DownloadOptions,
      status: row.status as QueuedDownload['status'],
      error: row.error as string | null
    }))
  }

  saveQueued({ video, options, status, error }: QueuedDownload): void {
    this.db.prepare(`
      INSERT INTO queue (id, video, options, status, error) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET video = excluded.video, options = excluded.options, status = excluded.status, error = excluded.error
    `).run(video.id, JSON.stringify(video), JSON.stringify(options), status, error)
  }

  removeQueued(id: string): void {
    this.db.prepare('DELETE FROM queue WHERE id = ?').run(id)
  }

  addVideo(v: StoredVideo): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO videos
        (id, title, channel, duration, viewCount, description, uploadDate, filePath, fileSize, audioOnly, downloadedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(v.id, v.title, v.channel, v.duration, v.viewCount, v.description, v.uploadDate,
      v.filePath, v.fileSize, v.audioOnly ? 1 : 0, v.downloadedAt)
  }

  videos(): LibraryVideo[] {
    return this.db.prepare('SELECT * FROM videos ORDER BY downloadedAt DESC').all().map(toVideo)
  }

  video(id: string): LibraryVideo | null {
    const row = this.db.prepare('SELECT * FROM videos WHERE id = ?').get(id)
    return row ? toVideo(row) : null
  }
}

function toVideo(row: Record<string, unknown>): LibraryVideo {
  const stored = row as unknown as StoredVideo
  return {
    ...stored,
    audioOnly: Boolean(row.audioOnly),
    live: false,
    thumbnail: `media://thumb/${stored.id}`,
    missing: !existsSync(stored.filePath)
  }
}
