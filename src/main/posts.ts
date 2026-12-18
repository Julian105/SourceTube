import type { Post, PostsPage, VideoSummary } from '../shared/types'
import { isVideoId, thumbnailUrl } from '../shared/videoId'
import type { Fetch } from './feeds'

// yt-dlp cannot read community posts, so this reads YouTube's own page.
// If YouTube changes its layout, this is the only file that needs to follow.

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const CHANGED = 'The posts could not be read. YouTube may have changed its page.'
const PICTURE_HOST = /^https:\/\/[\w.-]+\.(ggpht|googleusercontent)\.com\//
const FALLBACK_VERSION = '2.20261217.11.00'

export const isPostsToken = (value: unknown): value is string => typeof value === 'string' && /^[\w%=-]{1,4000}$/.test(value)

export class PostReader {
  private version = FALLBACK_VERSION

  constructor(private fetch: Fetch) {}

  /** The channel is an ID or @handle. "next" comes from the previous page. */
  async read(channel: string, next: string | null): Promise<PostsPage> {
    if (next) {
      const body = { context: { client: { clientName: 'WEB', clientVersion: this.version, hl: 'en' } }, continuation: next }
      const response = await this.request('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
        method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }
      })
      return parsePosts((await response.json()) as Json)
    }
    const path = channel.startsWith('@') ? encodeURIComponent(channel) : `channel/${channel}`
    const html = await (await this.request(`https://www.youtube.com/${path}/posts?hl=en`, {})).text()
    this.version = /"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/.exec(html)?.[1] ?? this.version
    return parsePosts(pageData(html))
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    let response: Response
    try {
      response = await this.fetch(url, { ...init, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(30_000) })
    } catch {
      throw new Error('Could not reach YouTube. Check your connection.')
    }
    if (response.status === 404) throw new Error('YouTube does not know this channel. It may have been removed.')
    if (response.status === 429) throw new Error('YouTube is limiting requests from your connection. Try again later.')
    if (!response.ok) throw new Error(`YouTube did not send the posts (error ${response.status}).`)
    return response
  }
}

/** The data YouTube's page is built from. */
export function pageData(html: string): Json {
  const json = /var ytInitialData = (\{.*?\});<\/script>/s.exec(html)?.[1]
  if (!json) throw new Error(CHANGED)
  return JSON.parse(json) as Json
}

export function parsePosts(data: Json): PostsPage {
  const items = findList(data) ?? []
  const posts = items.flatMap((item): Post[] => {
    const post = item.backstagePostThreadRenderer?.post
    // Shared posts wrap the original.
    const found = post?.backstagePostRenderer ?? post?.sharedPostRenderer?.originalPost?.backstagePostRenderer
    return found?.postId ? [parsePost(found, post.sharedPostRenderer)] : []
  })
  const token = items.at(-1)?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token
  // Channels without posts have no such tab, and YouTube shows another one instead.
  if (!posts.length && hasPostsTab(data)) throw new Error(CHANGED)
  return { posts, next: isPostsToken(token) ? token : null }
}

function parsePost(post: Json, shared?: Json): Post {
  const attachment: Json = post.backstageAttachment ?? {}
  const pictures: Json[] = attachment.postMultiImageRenderer?.images ?? [attachment]
  const poll = attachment.pollRenderer
  const playlist = attachment.playlistRenderer
  return {
    id: post.postId,
    author: text(post.authorText),
    text: [text(shared?.content), text(post.contentText)].filter(Boolean).join('\n\n'),
    time: text(post.publishedTimeText),
    likes: text(post.voteCount),
    pictures: pictures.map((item) => picture(item.backstageImageRenderer?.image)).filter((url) => url !== null),
    video: video(attachment.videoRenderer),
    playlist: playlist ? text(playlist.title) : null,
    poll: poll ? { choices: (poll.choices ?? []).map((choice: Json) => text(choice.text)), votes: text(poll.totalVotes) } : null
  }
}

/** YouTube shortens links in the visible text; this puts the full address back. */
function text(value: Json | undefined): string {
  if (!value) return ''
  if (typeof value.simpleText === 'string') return value.simpleText
  return (value.runs ?? []).map((run: Json) => link(run.navigationEndpoint) ?? run.text ?? '').join('')
}

function link(endpoint: Json | undefined): string | null {
  const url = endpoint?.urlEndpoint?.url
  if (typeof url !== 'string') return null
  try {
    const { hostname, pathname, searchParams } = new URL(url)
    const redirect = hostname.endsWith('youtube.com') && pathname === '/redirect'
    return (redirect && searchParams.get('q')) || url
  } catch {
    return null
  }
}

/** The largest offered version is cropped to a square. Asking without the crop gives the whole picture. */
function picture(image: Json | undefined): string | null {
  const url = image?.thumbnails?.at(-1)?.url
  return typeof url === 'string' && PICTURE_HOST.test(url) ? url.replace(/=[^/]*$/, '=s1024-rw-nd-v1') : null
}

function video(item: Json | undefined): VideoSummary | null {
  if (!isVideoId(item?.videoId)) return null // Also when the video was deleted.
  const owner = item.ownerText?.runs?.[0]
  const length = text(item.lengthText)
  const views = text(item.viewCountText).replace(/\D/g, '')
  return {
    id: item.videoId, title: text(item.title), channel: owner?.text ?? '',
    channelId: owner?.navigationEndpoint?.browseEndpoint?.browseId,
    duration: /^[\d:]+$/.test(length) ? length.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) : null,
    viewCount: views ? Number(views) : null, thumbnail: thumbnailUrl(item.videoId), live: false
  }
}

/** The list that holds the posts, wherever it is. */
function findList(value: unknown): Json[] | null {
  if (!value || typeof value !== 'object') return null
  if (Array.isArray(value) && value.some((item) => item?.backstagePostThreadRenderer)) return value as Json[]
  for (const child of Object.values(value)) {
    const found = findList(child)
    if (found) return found
  }
  return null
}

const hasPostsTab = (data: Json): boolean =>
  (data.contents?.twoColumnBrowseResultsRenderer?.tabs ?? []).some((tab: Json) =>
    /\/(posts|community)$/.test(tab.tabRenderer?.endpoint?.commandMetadata?.webCommandMetadata?.url ?? ''))
