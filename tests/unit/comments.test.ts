import { describe, expect, it } from 'vitest'
import { hasMoreComments, toThreads } from '../../src/renderer/src/comments'
import { COMMENT_LIMITS, type VideoComment } from '../../src/shared/types'

const comment = (id: string, parent: string | null = null): VideoComment =>
  ({ id, parent, author: 'A', text: id, likes: 0, time: '', pinned: false, byCreator: false })

describe('comments below a video', () => {
  it('puts replies below the comment they belong to, in order', () => {
    const threads = toThreads([comment('a'), comment('a1', 'a'), comment('b'), comment('a2', 'a'), comment('b1', 'b')])
    expect(threads.map(({ comment, replies }) => [comment.id, ...replies.map((reply) => reply.id)])).toEqual([['a', 'a1', 'a2'], ['b', 'b1']])
  })
  it('offers more only if the last step was full and there is a next one', () => {
    expect(hasMoreComments(0, 20)).toBe(true)
    expect(hasMoreComments(0, 19)).toBe(false)
    expect(hasMoreComments(1, 59)).toBe(false)
    expect(hasMoreComments(1, 60)).toBe(true)
    expect(hasMoreComments(COMMENT_LIMITS.length - 1, 300)).toBe(false)
  })
})
