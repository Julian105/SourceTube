import { COMMENT_LIMITS, type CommentSort, type CommentsPage, type VideoComment } from '../shared/types'
import type { Fetch } from './feeds'
import { changed, isToken, WebClient, type Json } from './webClient'

// Asks YouTube directly, because yt-dlp starts from the beginning for every "Show more".
// If YouTube changes its layout, this is the only file that needs to follow. Until then, yt-dlp takes over.

/** Instead of YouTube's marker: yt-dlp has more. */
const WITH_YTDLP = 'yt-dlp'

interface CommentsOptions {
  fetch: Fetch
  ytdlp(id: string, sort: CommentSort, limit: number, replies: boolean): Promise<VideoComment[]>
}

export class Comments {
  private web: WebClient
  /** Where the comments of the latest video start. Saves loading its page again to sort them differently. */
  private start: { id: string; tokens: Record<CommentSort, string> } | null = null

  constructor(private o: CommentsOptions) {
    this.web = new WebClient(o.fetch, 'comments')
  }

  /**
   * "next" comes from the previous page, "shown" is how many comments there are so far, without replies.
   * With yt-dlp, the page repeats those. Only yt-dlp can fetch all replies along with the comments.
   */
  async read(id: string, sort: CommentSort, next: string | null, shown: number, replies: boolean): Promise<CommentsPage> {
    if (next !== WITH_YTDLP && !replies) {
      try {
        return isToken(next) ? parsePage(await this.web.part('next', next)) : await this.first(id, sort)
      } catch (error) {
        this.start = null
        console.error('Comments: using yt-dlp instead.', error)
      }
    }
    const limit = COMMENT_LIMITS.find((limit) => limit > shown)
    if (!limit) return { comments: [], next: null, source: 'yt-dlp' }
    const comments = await this.o.ytdlp(id, sort, limit, replies)
    // Fewer than asked for means that there are no others. Replies do not count.
    const full = comments.filter((comment) => !comment.parent).length >= limit
    return { comments, next: full && limit < COMMENT_LIMITS.at(-1)! ? WITH_YTDLP : null, source: 'yt-dlp' }
  }

  /** The replies to one comment. "next" comes from that comment. */
  async replies(next: string): Promise<CommentsPage> {
    return parsePage(await this.web.part('next', next))
  }

  private async first(id: string, sort: CommentSort): Promise<CommentsPage> {
    if (this.start?.id === id) return parsePage(await this.web.part('next', this.start.tokens[sort]))
    const section = findSection(await this.web.page(`watch?v=${id}&hl=en`))
    if (section?.contents?.[0]?.messageRenderer) return { comments: [], next: null, source: 'youtube' } // Turned off.
    const token = tokenIn(section?.contents?.[0])
    if (!token) throw changed('comments')
    const data = await this.web.part('next', token)
    const [top, newest] = sortTokens(data)
    if (top && newest) this.start = { id, tokens: { top, new: newest } }
    if (sort === 'top') return parsePage(data)
    if (!newest) throw changed('comments')
    return parsePage(await this.web.part('next', newest))
  }
}

const findSection = (data: Json): Json | undefined =>
  (data.contents?.twoColumnWatchNextResults?.results?.results?.contents ?? [])
    .map((item: Json) => item.itemSectionRenderer).find((section: Json) => section?.sectionIdentifier === 'comment-item-section')

const lists = (data: Json): Json[][] =>
  [...(data.onResponseReceivedEndpoints ?? []), ...(data.onResponseReceivedActions ?? [])]
    .map((item: Json) => (item.reloadContinuationItemsCommand ?? item.appendContinuationItemsAction)?.continuationItems ?? [])

const sortTokens = (data: Json): (string | null)[] => {
  const header = lists(data).flat().find((item) => item.commentsHeaderRenderer)?.commentsHeaderRenderer
  return (header?.sortMenu?.sortFilterSubMenuRenderer?.subMenuItems ?? []).map((item: Json) => valid(item.serviceEndpoint?.continuationCommand?.token))
}

const valid = (token: unknown): string | null => (isToken(token) ? token : null)
/** From the last item of a list. */
const tokenIn = (item: Json | undefined): string | null => {
  const more = item?.continuationItemRenderer
  return valid((more?.continuationEndpoint ?? more?.button?.buttonRenderer?.command)?.continuationCommand?.token)
}

export function parsePage(data: Json): CommentsPage {
  const found = lists(data)
  if (!found.length) throw changed('comments')
  const items = found.flat()
  const entities = new Map<string, Json>((data.frameworkUpdates?.entityBatchUpdate?.mutations ?? [])
    .flatMap(({ entityKey, payload }: Json) => (payload?.commentEntityPayload ? [[entityKey, payload.commentEntityPayload]] : [])))
  const comments = parseItems(items, entities)
  if (!comments.length && items.some((item) => item.commentThreadRenderer || item.commentViewModel)) throw changed('comments')
  return { comments, next: tokenIn(items.at(-1)), source: 'youtube' }
}

/** Replies can have replies of their own, some of which come along. */
function parseItems(items: Json[], entities: Map<string, Json>): VideoComment[] {
  return items.flatMap((item) => {
    const thread = item.commentThreadRenderer
    const view = thread?.commentViewModel?.commentViewModel ?? item.commentViewModel
    const entity = entities.get(view?.commentKey)
    if (!entity?.properties?.commentId) return []
    const below = thread?.replies?.commentRepliesRenderer
    const inside: Json[] = below?.subThreads ?? below?.contents ?? []
    return [parseComment(entity, Boolean(view.pinnedText), tokenIn(inside.at(-1))), ...parseItems(inside, entities)]
  })
}

function parseComment({ properties, author, toolbar }: Json, pinned: boolean, repliesNext: string | null): VideoComment {
  const id: string = properties.commentId
  return {
    id,
    parent: id.includes('.') ? id.split('.')[0]! : null, // A reply's ID starts with the one of the comment.
    author: author?.displayName || 'Unknown',
    text: properties.content?.content ?? '',
    time: properties.publishedTime ?? '',
    likes: amount(toolbar?.likeCountNotliked),
    byCreator: author?.isCreator === true,
    pinned,
    replyCount: amount(toolbar?.replyCount),
    repliesNext
  }
}

/** "2.7K" becomes 2700. */
export function amount(text: unknown): number {
  const match = /^([\d.,]+)\s*([KMB]?)/.exec(typeof text === 'string' ? text.trim() : '')
  if (!match) return 0
  return Math.round(Number(match[1]!.replace(/,/g, '')) * { '': 1, K: 1e3, M: 1e6, B: 1e9 }[match[2] as '' | 'K' | 'M' | 'B'])
}
