import { COMMENT_LIMITS, type VideoComment } from '../../shared/types'

export interface Thread {
  comment: VideoComment
  replies: VideoComment[]
}

export const toThreads = (comments: VideoComment[]): Thread[] =>
  comments.filter((comment) => !comment.parent)
    .map((comment) => ({ comment, replies: comments.filter((reply) => reply.parent === comment.id) }))

/** Fewer comments than asked for means that there are no others. Replies do not count. */
export const hasMoreComments = (level: number, count: number): boolean =>
  level < COMMENT_LIMITS.length - 1 && count >= COMMENT_LIMITS[level]!
