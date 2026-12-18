import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { LibraryVideo, Settings } from '../shared/types'

type Stored = Omit<LibraryVideo, 'missing' | 'thumbnail' | 'live'>

export class Database {
  private db: DatabaseSync

  constructor(path: string, private defaults: Settings) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS videos (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        channel TEXT NOT NULL,
        duration REAL,
        viewCount INTEGER,
        description TEXT NOT NULL,
        uploadDate TEXT,
        filePath TEXT NOT NULL,
        fileSize INTEGER NOT NULL,
        audioOnly INTEGER NOT NULL,
        downloadedAt INTEGER NOT NULL
      );
    `)
  }

  settings(): Settings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
    return { ...this.defaults, ...Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value)])) }
  }

  saveSettings(patch: Partial<Settings>): void {
    const save = this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    for (const [key, value] of Object.entries(patch)) save.run(key, JSON.stringify(value))
  }

  addVideo(v: Stored): void {
    this.db
      .prepare('INSERT OR REPLACE INTO videos VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(v.id, v.title, v.channel, v.duration, v.viewCount, v.description, v.uploadDate,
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
  const stored = row as unknown as Stored
  return {
    ...stored,
    audioOnly: Boolean(row.audioOnly),
    live: false,
    thumbnail: `media://thumb/${stored.id}`,
    missing: !existsSync(stored.filePath)
  }
}
