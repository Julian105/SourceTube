import { computed, reactive, type ComputedRef } from 'vue'
import type { CommentSort, CommentsPage, VideoComment } from '../../shared/types'
import { errorText } from './store/state'

export interface Thread {
  comment: VideoComment
  replies: VideoComment[]
}

/** Replies to replies are shown on the same level. */
export function toThreads(comments: VideoComment[]): Thread[] {
  const threads = new Map<string, Thread>()
  for (const comment of comments) if (!comment.parent) threads.set(comment.id, { comment, replies: [] })
  for (const reply of comments) if (reply.parent) (threads.get(reply.parent) ?? threads.get(reply.parent.split('.')[0]!))?.replies.push(reply)
  return [...threads.values()]
}

interface CommentsState {
  opened: boolean
  sort: CommentSort
  /** All at once, which only yt-dlp can do. */
  withReplies: boolean
  comments: VideoComment[]
  next: string | null
  source: CommentsPage['source']
  loading: boolean
  problem: string
  /** By the ID of the comment whose replies were asked for. */
  replies: Record<string, { loading: boolean; problem: string }>
}

/** The comments below one video. Nothing is requested until load() is called. */
export function useComments(id: string): {
  state: CommentsState
  threads: ComputedRef<Thread[]>
  load(): Promise<void>
  restart(): Promise<void>
  loadReplies(commentId: string): Promise<void>
} {
  const state = reactive<CommentsState>({
    opened: false, sort: 'top', withReplies: false, comments: [], next: null, source: 'youtube', loading: false, problem: '', replies: {}
  })
  const threads = computed(() => toThreads(state.comments))
  /** Changes with the sorting, so that answers to earlier requests are ignored. */
  let round = 0

  /** YouTube sometimes sends a comment twice, and yt-dlp always starts from the beginning. */
  function add(comments: VideoComment[], at = state.comments.length): void {
    const known = new Set(state.comments.map((comment) => comment.id))
    state.comments.splice(at, 0, ...comments.filter((comment) => !known.has(comment.id) && known.add(comment.id)))
  }

  async function load(): Promise<void> {
    if (state.loading) return
    const current = round
    Object.assign(state, { opened: true, loading: true, problem: '' })
    try {
      const page = await window.api.comments(id, state.sort, state.next, threads.value.length, state.withReplies)
      if (current !== round) return
      add(page.comments)
      state.next = page.next
      state.source = page.source
    } catch (error) {
      if (current === round) state.problem = errorText(error)
    } finally {
      if (current === round) state.loading = false
    }
  }

  function restart(): Promise<void> {
    round++
    Object.assign(state, { comments: [], next: null, loading: false, replies: {} })
    return load()
  }

  async function loadReplies(commentId: string): Promise<void> {
    const comment = state.comments.find((item) => item.id === commentId)
    if (!comment?.repliesNext || state.replies[commentId]?.loading) return
    const current = round
    state.replies[commentId] = { loading: true, problem: '' }
    let problem = ''
    try {
      const page = await window.api.commentReplies(comment.repliesNext)
      if (current !== round) return
      // Replies to a reply belong right below it.
      add(page.comments, comment.parent ? state.comments.indexOf(comment) + 1 : undefined)
      comment.repliesNext = page.next
    } catch (error) {
      problem = errorText(error)
    }
    if (current === round) state.replies[commentId] = { loading: false, problem }
  }

  return { state, threads, load, restart, loadReplies }
}
