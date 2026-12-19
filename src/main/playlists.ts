import type { DatabaseSync } from 'node:sqlite'
import type { Playlist, VideoSummary } from '../shared/types'
import { thumbnailUrl } from '../shared/videoId'

/** This one always exists. */
export const WATCH_LATER = 1

/** Your own playlists. They keep a video's details, so they work without the file. */
export class PlaylistStore {
  constructor(private db: DatabaseSync) {}

  list(): Playlist[] {
    const videoIds = this.db.prepare('SELECT videoId FROM playlist_videos WHERE playlistId = ? ORDER BY position')
    return (this.db.prepare('SELECT id, name FROM playlists ORDER BY id != 1, name COLLATE NOCASE').all() as { id: number; name: string }[])
      .map(({ id, name }) => ({ id, name, videoIds: videoIds.all(id).map((row) => row.videoId as string) }))
  }

  videos(id: number): VideoSummary[] {
    return this.db.prepare('SELECT video FROM playlist_videos WHERE playlistId = ? ORDER BY position').all(id)
      .map((row) => JSON.parse(row.video as string) as VideoSummary)
  }

  contains(videoId: string): boolean {
    return this.db.prepare('SELECT 1 FROM playlist_videos WHERE videoId = ? LIMIT 1').get(videoId) !== undefined
  }

  create(name: string): number {
    return Number(this.db.prepare('INSERT INTO playlists (name) VALUES (?)').run(this.freeName(name)).lastInsertRowid)
  }

  rename(id: number, name: string): void {
    if (id === WATCH_LATER) throw new Error('This playlist cannot be renamed.')
    this.db.prepare('UPDATE playlists SET name = ? WHERE id = ?').run(this.freeName(name, id), id)
  }

  remove(id: number): void {
    if (id === WATCH_LATER) return
    this.db.prepare('DELETE FROM playlist_videos WHERE playlistId = ?').run(id)
    this.db.prepare('DELETE FROM playlists WHERE id = ?').run(id)
  }

  add(id: number, { id: videoId, title, channel, channelId, duration, viewCount, live }: VideoSummary): void {
    if (!this.db.prepare('SELECT 1 FROM playlists WHERE id = ?').get(id)) throw new Error('This playlist no longer exists.')
    const video: VideoSummary = { id: videoId, title, channel, channelId, duration, viewCount, live, thumbnail: thumbnailUrl(videoId) }
    this.db.prepare('INSERT OR IGNORE INTO playlist_videos (playlistId, videoId, video) VALUES (?, ?, ?)').run(id, videoId, JSON.stringify(video))
  }

  take(id: number, videoId: string): void {
    this.db.prepare('DELETE FROM playlist_videos WHERE playlistId = ? AND videoId = ?').run(id, videoId)
  }

  private freeName(text: string, own = 0): string {
    const name = text.trim().slice(0, 80)
    if (!name) throw new Error('A playlist needs a name.')
    if (this.db.prepare('SELECT 1 FROM playlists WHERE name = ? COLLATE NOCASE AND id != ?').get(name, own)) {
      throw new Error(`There is already a playlist called “${name}”.`)
    }
    return name
  }
}
