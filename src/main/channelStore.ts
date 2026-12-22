import type { DatabaseSync } from 'node:sqlite'
import { QUALITIES, VIDEO_FORMATS } from '../shared/settings'
import { LATEST_COUNTS, type ChannelOptions, type FeedKind, type FeedVideo, type Subscription } from '../shared/types'
import { thumbnailUrl } from '../shared/videoId'

const KEEP_PER_CHANNEL = 100

const DEFAULTS: ChannelOptions = { auto: false, quality: null, videoFormat: null, skipShorts: true, maxMinutes: 0, keepNewest: 0, groups: [], neverDownload: false }

const VALID: Record<keyof ChannelOptions, (value: unknown) => boolean> = {
  auto: (v) => typeof v === 'boolean',
  quality: (v) => v === null || QUALITIES.includes(v as never),
  videoFormat: (v) => v === null || VIDEO_FORMATS.includes(v as never),
  skipShorts: (v) => typeof v === 'boolean',
  maxMinutes: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100_000,
  keepNewest: (v) => v === 0 || LATEST_COUNTS.includes(v as never),
  groups: Array.isArray,
  neverDownload: (v) => typeof v === 'boolean'
}

const MAX_GROUPS = 10
const cleanGroups = (groups: unknown[]): string[] =>
  [...new Set(groups.filter((group) => typeof group === 'string').map((group) => group.trim().slice(0, 40)).filter(Boolean))].slice(0, MAX_GROUPS)

export function cleanChannelOptions(input: unknown): Partial<ChannelOptions> {
  const options: Partial<ChannelOptions> = Object.fromEntries(Object.entries(input ?? {}).filter(([key, value]) =>
    Object.hasOwn(VALID, key) && VALID[key as keyof ChannelOptions](value)))
  return options.groups ? { ...options, groups: cleanGroups(options.groups) } : options
}

/** 'feed': downloaded for being among the newest of the whole feed, so it may be deleted once it no longer is. */
export type Decision = 'queued' | 'skipped' | 'feed'

/** Channels that are never downloaded from take no places among the newest. */
const NEWEST = `SELECT feed.id, feed.published FROM feed JOIN channels ON channels.id = feed.channelId
  WHERE feed.short = 0 AND NOT ifnull(json_extract(channels.options, '$.neverDownload'), 0)
  ORDER BY feed.published DESC, feed.id LIMIT ?`

export interface Candidate {
  video: FeedVideo
  options: ChannelOptions
}

type Row = Record<string, unknown>

/** Subscribed channels and their recent videos. */
export class ChannelStore {
  constructor(private db: DatabaseSync) {}

  list(): Subscription[] {
    return this.db.prepare('SELECT * FROM channels ORDER BY name COLLATE NOCASE').all().map(toSubscription)
  }

  get(id: string): Subscription | null {
    const row = this.db.prepare('SELECT * FROM channels WHERE id = ?').get(id)
    return row ? toSubscription(row) : null
  }

  /** Returns false if it was already there. */
  add(id: string, name: string): boolean {
    return this.db.prepare('INSERT OR IGNORE INTO channels (id, name, options, autoSince) VALUES (?, ?, ?, 0)')
      .run(id, name || id, JSON.stringify(DEFAULTS)).changes > 0
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM channels WHERE id = ?').run(id)
    this.db.prepare('DELETE FROM feed WHERE channelId = ?').run(id)
  }

  update(id: string, patch: Partial<ChannelOptions>, now = Date.now()): void {
    const current = this.get(id)
    if (!current) return
    const { quality, videoFormat, skipShorts, maxMinutes, keepNewest, groups, neverDownload } = { ...current, ...patch }
    const auto = !neverDownload && ({ ...current, ...patch }).auto // "Never" wins.
    this.db.prepare('UPDATE channels SET options = ? WHERE id = ?')
      .run(JSON.stringify({ auto, quality, videoFormat, skipShorts, maxMinutes, keepNewest, groups, neverDownload }), id)
    // Only videos published from now on, never the whole back catalogue.
    if (auto && !current.auto) this.db.prepare('UPDATE channels SET autoSince = ? WHERE id = ?').run(now, id)
  }

  setError(id: string, error: string): void {
    this.db.prepare('UPDATE channels SET error = ? WHERE id = ?').run(error, id)
  }

  /** Returns the videos that came out since the last time. */
  saveFeed(id: string, name: string, videos: FeedVideo[]): FeedVideo[] {
    if (!this.get(id)) return [] // Unsubscribed while it was being fetched.
    const known = new Set(this.db.prepare('SELECT id FROM feed WHERE channelId = ?').all(id).map((row) => row.id))
    this.db.prepare('UPDATE channels SET error = NULL, name = ? WHERE id = ?').run(name || id, id)
    const save = this.db.prepare(`
      INSERT INTO feed (id, channelId, title, published, short, views) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET title = excluded.title, views = excluded.views, short = excluded.short`)
    for (const v of videos) save.run(v.id, id, v.title, v.published, v.short ? 1 : 0, v.viewCount)
    this.db.prepare(`DELETE FROM feed WHERE channelId = ? AND id NOT IN
      (SELECT id FROM feed WHERE channelId = ? ORDER BY published DESC LIMIT ${KEEP_PER_CHANNEL})`).run(id, id)
    return known.size ? videos.filter((video) => !known.has(video.id)) : [] // At first, everything is there already.
  }

  /** By channel: videos whose length has not been looked up. Channels with the newest ones come first. */
  withoutLength(): Map<string, { id: string; published: number }[]> {
    const channels = new Map<string, { id: string; published: number }[]>()
    for (const row of this.db.prepare('SELECT id, channelId, published FROM feed WHERE duration IS NULL ORDER BY published DESC').all()) {
      const channelId = row.channelId as string
      if (!channels.has(channelId)) channels.set(channelId, [])
      channels.get(channelId)!.push({ id: row.id as string, published: row.published as number })
    }
    return channels
  }

  /** Null: it cannot be found out, so do not look again. */
  saveLengths(lengths: Map<string, number | null>): void {
    const save = this.db.prepare('UPDATE feed SET duration = ? WHERE id = ?')
    for (const [id, length] of lengths) save.run(length ?? 0, id)
  }

  /** The newest videos of all channels, or of one group of them. */
  feed(kind: FeedKind, limit: number, group?: string): FeedVideo[] {
    return this.db.prepare(`
      SELECT feed.*, channels.name FROM feed JOIN channels ON channels.id = feed.channelId
      WHERE feed.short = ? ${group === undefined ? '' : "AND EXISTS (SELECT 1 FROM json_each(channels.options, '$.groups') WHERE value = ?)"}
      ORDER BY published DESC LIMIT ?`).all(kind === 'shorts' ? 1 : 0, ...(group === undefined ? [] : [group]), limit).map(toFeedVideo)
  }

  /** New videos of auto-download channels that nothing has been decided about, oldest first. */
  candidates(): Candidate[] {
    return this.db.prepare(`
      SELECT feed.*, channels.name, channels.options FROM feed JOIN channels ON channels.id = feed.channelId
      WHERE feed.decision IS NULL AND feed.published > channels.autoSince AND json_extract(channels.options, '$.auto')
      ORDER BY published`).all().map((row) => ({ video: toFeedVideo(row), options: toOptions(row) }))
  }

  /** The newest videos of the whole feed, without Shorts, that nothing has been decided about. Newest first. */
  newest(count: number): Candidate[] {
    return this.db.prepare(`
      SELECT feed.*, channels.name, channels.options FROM feed JOIN channels ON channels.id = feed.channelId
      WHERE feed.decision IS NULL AND feed.id IN (SELECT id FROM (${NEWEST})) ORDER BY published DESC, feed.id`)
      .all(count).map((row) => ({ video: toFeedVideo(row), options: toOptions(row) }))
  }

  /**
   * Videos that were downloaded for being among the newest of the feed, and that enough newer ones have replaced.
   * Not being among the newest is not enough: that also happens when their channel is set to never download.
   */
  droppedOut(count: number): string[] {
    return this.db.prepare(`
      WITH newest AS (${NEWEST})
      SELECT id FROM feed WHERE decision = 'feed' AND id NOT IN (SELECT id FROM newest)
        AND (SELECT count(*) FROM newest) >= ? AND published <= ifnull((SELECT min(published) FROM newest), published)`)
      .all(count, count).map((row) => row.id as string)
  }

  /** Remembered for good, so that a video you delete or cancel is not downloaded again. */
  decide(id: string, decision: Decision): void {
    this.db.prepare('UPDATE feed SET decision = ? WHERE id = ?').run(decision, id)
  }
}

const toOptions = (row: Row): ChannelOptions =>
  ({ ...DEFAULTS, ...cleanChannelOptions(JSON.parse(row.options as string)) })

const toSubscription = (row: Row): Subscription =>
  ({ id: row.id as string, name: row.name as string, error: row.error as string | null, ...toOptions(row) })

const toFeedVideo = (row: Row): FeedVideo => ({
  id: row.id as string, title: row.title as string, channel: row.name as string, channelId: row.channelId as string,
  duration: (row.duration as number | null) || null, viewCount: row.views as number | null, thumbnail: thumbnailUrl(row.id as string), live: false,
  published: row.published as number, short: Boolean(row.short)
})
