import type { FeedVideo } from '../shared/types'
import { isVideoId, thumbnailUrl } from '../shared/videoId'

export interface Feed {
  name: string
  videos: FeedVideo[]
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const decode = (text: string): string =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name] ?? all
    const code = dec ? Number(dec) : Number.parseInt(hex!, 16)
    return code <= 0x10ffff ? String.fromCodePoint(code) : all
  })

const tag = (xml: string, name: string): string =>
  decode(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)?.[1]?.trim() ?? '')

/** Reads YouTube's RSS feed: the 15 newest videos of a channel. It has no lengths and does not mark live streams. */
export function parseFeed(xml: string, channelId: string): Feed {
  const [head = '', ...entries] = xml.split('<entry>')
  if (!head.includes('<feed')) throw new Error('YouTube sent something other than a feed.')
  const name = tag(head, 'title')
  const videos = entries.flatMap((entry): FeedVideo[] => {
    const id = tag(entry, 'yt:videoId')
    const published = Date.parse(tag(entry, 'published'))
    if (!isVideoId(id) || Number.isNaN(published)) return []
    const views = /<media:statistics views="(\d+)"/.exec(entry)?.[1]
    return [{
      id, title: tag(entry, 'title'), channel: name, channelId, duration: null,
      viewCount: views ? Number(views) : null, thumbnail: thumbnailUrl(id), live: false,
      published, short: entry.includes(`href="https://www.youtube.com/shorts/${id}"`)
    }]
  })
  return { name, videos }
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export async function fetchFeed(fetch: Fetch, channelId: string): Promise<Feed> {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(30_000) })
    if (response.ok) return parseFeed(await response.text(), channelId)
    // YouTube's feeds fail now and then for channels that are fine.
    if (attempt === 2) {
      throw new Error(response.status === 404
        ? 'YouTube has no feed for this channel. It may have been removed.'
        : `YouTube did not send the feed (error ${response.status}).`)
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}
