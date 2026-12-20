import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { amount, Comments, parsePage } from '../../src/main/comments'
import { toThreads, useComments } from '../../src/renderer/src/comments'
import type { CommentsPage, VideoComment } from '../../src/shared/types'

const ID = 'aqz-KE-bpKQ'
const comment = (id: string, more: Partial<VideoComment> = {}): VideoComment => ({
  id, parent: id.includes('.') ? id.split('.')[0]! : null, author: 'A', text: id, likes: 0, time: '', pinned: false, byCreator: false,
  replyCount: 0, repliesNext: null, ...more
})
const ids = (comments: VideoComment[]): string[] => comments.map(({ id }) => id)

// What YouTube sends, shortened to what matters.
const more = (token: string): object => ({ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token } } } })
const moreButton = (token: string): object => ({ continuationItemRenderer: { button: { buttonRenderer: { command: { continuationCommand: { token } } } } } })
const view = (id: string, extra: object = {}): object => ({ commentViewModel: { commentKey: `key ${id}`, ...extra } })
const thread = (id: string, replies?: object, extra?: object): object =>
  ({ commentThreadRenderer: { commentViewModel: view(id, extra), ...(replies && { replies: { commentRepliesRenderer: replies } }) } })
const header = (...tokens: string[]): object => ({ commentsHeaderRenderer: { sortMenu: { sortFilterSubMenuRenderer: {
  subMenuItems: tokens.map((token) => ({ serviceEndpoint: { continuationCommand: { token } } }))
} } } })
const part = (known: string[], ...items: object[]): object => ({
  onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems: items } }],
  frameworkUpdates: { entityBatchUpdate: { mutations: [{ entityKey: 'other', payload: {} }, ...known.map((id) => ({ entityKey: `key ${id}`, payload: { commentEntityPayload: {
    properties: { commentId: id, content: { content: `text ${id}` }, publishedTime: '2 years ago' },
    author: { displayName: '@x', isCreator: id === 'a' }, toolbar: { likeCountNotliked: '2.7K', replyCount: '21' }
  } } }))] } }
})
const page = (contents: object): string => `<script>var ytInitialData = ${JSON.stringify({ contents: { twoColumnWatchNextResults: { results: { results: { contents: [
  {}, { itemSectionRenderer: { sectionIdentifier: 'comment-item-section', contents: [contents] } }
] } } } } })};</script>`

describe('comments from YouTube', () => {
  it('are read with everything that is shown', () => {
    const { comments, next } = parsePage(part(['a', 'b'], thread('a', { contents: [more('R')] }, { pinnedText: 'Pinned' }), thread('b'), more('N')) as never)
    expect(next).toBe('N')
    expect(comments[0]).toEqual({
      id: 'a', parent: null, author: '@x', text: 'text a', time: '2 years ago', likes: 2700, byCreator: true, pinned: true, replyCount: 21, repliesNext: 'R'
    })
    expect(comments[1]).toMatchObject({ id: 'b', pinned: false, byCreator: false, repliesNext: null })
  })
  it('include replies, and replies to replies', () => {
    const { comments, next } = parsePage(part(['a.1', 'a.2', 'a.3'],
      view('a.1'), thread('a.2', { subThreads: [thread('a.3'), more('deep')] }), moreButton('N')) as never)
    expect(comments.map(({ id, parent, repliesNext }) => [id, parent, repliesNext])).toEqual([['a.1', 'a', null], ['a.2', 'a', 'deep'], ['a.3', 'a', null]])
    expect(next).toBe('N')
  })
  it('are not mistaken for missing when YouTube changes its layout', () => {
    expect(() => parsePage(part([], thread('a')) as never)).toThrow(/may have changed/)
    expect(() => parsePage({})).toThrow(/may have changed/)
    expect(parsePage(part([]) as never)).toMatchObject({ comments: [], next: null })
  })
  it('have their numbers written out', () => {
    expect(['', ' ', undefined, '7', '1,234', '2.7K', '13M', 'many'].map(amount)).toEqual([0, 0, 0, 7, 1234, 2700, 13e6, 0])
  })
})

describe('loading comments', () => {
  let asked: string[]
  let slow: unknown[][]
  let answers: Record<string, () => Response>
  let found: VideoComment[]
  let reader: Comments
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    asked = []
    slow = []
    found = []
    const json = (value: object) => () => Response.json(value)
    answers = {
      page: () => new Response(page(more('start'))),
      start: json(part(['a'], header('T', 'W'), thread('a'), more('2'))),
      2: json(part(['b'], thread('b'))),
      T: json(part(['a'], thread('a'))),
      W: json(part(['new'], thread('new')))
    }
    reader = new Comments({
      fetch: async (url, init) => {
        const key = init.method === 'POST' ? (JSON.parse(init.body as string) as { continuation: string }).continuation : 'page'
        asked.push(key)
        if (key === 'page') expect(url).toBe(`https://www.youtube.com/watch?v=${ID}&hl=en`)
        return answers[key]!()
      },
      ytdlp: async (...args) => {
        slow.push(args)
        return found
      }
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('fetches each part once', async () => {
    const first = await reader.read(ID, 'top', null, 0, false)
    const second = await reader.read(ID, 'top', first.next, 1, false)
    expect([ids(first.comments), ids(second.comments), second.next]).toEqual([['a'], ['b'], null])
    expect(asked).toEqual(['page', 'start', '2'])
    expect(slow).toEqual([])
  })
  it('sorts without loading the page of the video again', async () => {
    expect(ids((await reader.read(ID, 'new', null, 0, false)).comments)).toEqual(['new'])
    expect(ids((await reader.read(ID, 'top', null, 0, false)).comments)).toEqual(['a'])
    expect(asked).toEqual(['page', 'start', 'W', 'T'])
  })
  it('knows when comments are turned off', async () => {
    answers.page = () => new Response(page({ messageRenderer: {} }))
    expect(await reader.read(ID, 'top', null, 0, false)).toEqual({ comments: [], next: null, source: 'youtube' })
    expect(slow).toEqual([])
  })
  it.each([
    ['the page has changed', 'page', () => new Response('<html>')], ['YouTube refuses', 'start', () => new Response('', { status: 429 })],
    ['a part has changed', 'start', () => Response.json(part([], thread('a')))], ['it is not reachable', 'page', () => { throw new Error('net::') }]
  ])('uses yt-dlp when %s', async (_, key, answer) => {
    answers[key] = answer
    found = [comment('x'), comment('x.1')]
    expect(await reader.read(ID, 'top', null, 0, false)).toEqual({ comments: found, next: null, source: 'yt-dlp' })
    expect(slow).toEqual([[ID, 'top', 20, false]])
  })
  it('goes on with yt-dlp after what is already shown', async () => {
    answers[2] = () => new Response('', { status: 500 })
    found = Array.from({ length: 60 }, (_, i) => comment(`c${i}`))
    const { next } = await reader.read(ID, 'top', '2', 40, false)
    expect(next).toBe('yt-dlp')
    expect(slow).toEqual([[ID, 'top', 60, false]])
    asked = []
    await reader.read(ID, 'top', next, 60, false)
    expect([asked, slow[1]]).toEqual([[], [ID, 'top', 150, false]])
    found = Array.from({ length: 300 }, (_, i) => comment(`c${i}`))
    expect((await reader.read(ID, 'top', next, 150, false)).next).toBeNull()
    expect(await reader.read(ID, 'top', next, 300, false)).toMatchObject({ comments: [], next: null })
  })
  it('does not count replies when it looks whether yt-dlp has more', async () => {
    found = [...Array.from({ length: 19 }, (_, i) => comment(`c${i}`)), comment('c0.1')]
    expect(await reader.read(ID, 'top', null, 0, true)).toMatchObject({ next: null, source: 'yt-dlp' })
    expect([asked, slow]).toEqual([[], [[ID, 'top', 20, true]]])
  })
})

describe('comments below a video', () => {
  let pages: (CommentsPage | Error | Promise<CommentsPage>)[]
  let calls: unknown[][]
  const answer = (comments: VideoComment[], next: string | null = null, source: CommentsPage['source'] = 'youtube'): CommentsPage => ({ comments, next, source })
  beforeEach(() => {
    pages = []
    calls = []
    const reply = async (...args: unknown[]): Promise<CommentsPage> => {
      calls.push(args)
      const page = await pages.shift()!
      if (page instanceof Error) throw page
      return page
    }
    vi.stubGlobal('window', { api: { comments: reply, commentReplies: reply } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('puts replies below the comment they belong to, in order', () => {
    const threads = toThreads(['a', 'a.1', 'b', 'a.2', 'b.1'].map((id) => comment(id)).concat(comment('a.3', { parent: 'a.2' })))
    expect(threads.map(({ comment, replies }) => [comment.id, ...ids(replies)])).toEqual([['a', 'a.1', 'a.2', 'a.3'], ['b', 'b.1']])
  })
  it('adds each page to what is there, without showing any twice', async () => {
    const { state, load } = useComments(ID)
    expect(calls).toEqual([])
    pages = [answer([comment('a'), comment('b'), comment('a')], 'N'), answer([comment('b'), comment('c')], null, 'yt-dlp')]
    await load()
    await load()
    expect(ids(state.comments)).toEqual(['a', 'b', 'c'])
    expect([state.next, state.source, state.loading]).toEqual([null, 'yt-dlp', false])
    expect(calls).toEqual([[ID, 'top', null, 0, false], [ID, 'top', 'N', 2, false]])
  })
  it('keeps what is there when loading fails, and can try again', async () => {
    const { state, load } = useComments(ID)
    pages = [answer([comment('a')], 'N'), new Error('offline'), answer([comment('b')])]
    await load()
    await load()
    expect([ids(state.comments), state.problem, state.next]).toEqual([['a'], 'offline', 'N'])
    await load()
    expect([ids(state.comments), state.problem]).toEqual([['a', 'b'], ''])
  })
  it('ignores late answers after the sorting was changed', async () => {
    const { state, load, restart } = useComments(ID)
    let finish = (_: CommentsPage): void => {}
    pages = [new Promise((resolve) => (finish = resolve)), answer([comment('new')])]
    const first = load()
    state.sort = 'new'
    await restart()
    finish(answer([comment('old')]))
    await first
    expect(ids(state.comments)).toEqual(['new'])
    expect(calls[1]).toEqual([ID, 'new', null, 0, false])
  })
  it('loads the replies of one comment in parts', async () => {
    const { state, threads, load, loadReplies } = useComments(ID)
    pages = [answer([comment('a', { repliesNext: 'R' }), comment('b')]), answer([comment('a.1', { repliesNext: 'D' }), comment('a.2')], 'R2'), answer([comment('a.x')]), new Error('offline')]
    await load()
    await loadReplies('b') // Has none.
    await loadReplies('a')
    await loadReplies('a.1')
    expect(threads.value.map(({ comment, replies }) => [comment.id, ...ids(replies)])).toEqual([['a', 'a.1', 'a.x', 'a.2'], ['b']])
    await loadReplies('a')
    expect(calls.slice(1)).toEqual([['R'], ['D'], ['R2']])
    expect(state.replies.a).toEqual({ loading: false, problem: 'offline' })
    expect(state.comments[0]!.repliesNext).toBe('R2')
  })
})
