import { describe, expect, it } from 'vitest'
import { parsePosts, PostReader } from '../../src/main/posts'
import { pageData } from '../../src/main/webClient'

const thread = (post: object): object => ({ backstagePostThreadRenderer: { post: { backstagePostRenderer: post } } })
const crop = 'https://yt3.ggpht.com/abc-1=s800-c-fcrop64=1,00000000ffffffff-rw-nd-v1'
const image = (url: string): object => ({ backstageImageRenderer: { image: { thumbnails: [{ url: 'small' }, { url }] } } })
const more = { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'abc%3D' } } } }
const tabs = (...contents: object[]): object => ({
  contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: {
    endpoint: { commandMetadata: { webCommandMetadata: { url: '/@x/posts' } } }, content: { contents }
  } }] } }
})

describe('community posts', () => {
  it('reads text, full links, pictures, videos and polls', () => {
    const { posts, next } = parsePosts(tabs(
      thread({
        postId: '1', authorText: { runs: [{ text: 'X' }] }, publishedTimeText: { runs: [{ text: '1 day ago' }] }, voteCount: { simpleText: '1.2K' },
        contentText: { runs: [{ text: 'See ' }, {
          text: 'https://example.org/lo...',
          navigationEndpoint: { urlEndpoint: { url: 'https://www.youtube.com/redirect?event=x&q=https%3A%2F%2Fexample.org%2Flong%3Fa%3D1' } }
        }] },
        backstageAttachment: { postMultiImageRenderer: { images: [image(crop), image('https://evil.example/x=s1')] } }
      }),
      thread({ postId: '2', backstageAttachment: { videoRenderer: {
        videoId: 'aqz-KE-bpKQ', title: { runs: [{ text: 'T' }] }, lengthText: { simpleText: '1:02:03' }, viewCountText: { simpleText: '5,690 views' }
      } } }),
      thread({ postId: '3', backstageAttachment: { pollRenderer: { choices: [{ text: { runs: [{ text: 'Yes' }] } }], totalVotes: { simpleText: '80K votes' } } } }),
      more
    ))
    expect(next).toBe('abc%3D')
    expect(posts[0]).toMatchObject({
      author: 'X', text: 'See https://example.org/long?a=1', time: '1 day ago', likes: '1.2K',
      pictures: ['https://yt3.ggpht.com/abc-1=s1024-rw-nd-v1'], video: null, poll: null
    })
    expect(posts[1]).toMatchObject({ text: '', pictures: [], video: { id: 'aqz-KE-bpKQ', duration: 3723, viewCount: 5690 } })
    expect(posts[2]!.poll).toEqual({ choices: ['Yes'], votes: '80K votes' })
  })
  it('only unpacks YouTube\'s own redirects', () => {
    const run = (url: string): object => ({ text: 'short', navigationEndpoint: { urlEndpoint: { url } } })
    const read = (url: string): string => parsePosts(tabs(thread({ postId: '1', contentText: { runs: [run(url)] } }))).posts[0]!.text
    expect(read('https://www.google.com/search?q=cats')).toBe('https://www.google.com/search?q=cats')
    expect(read('https://www.youtube.com/redirect?q=https%3A%2F%2Fa.org')).toBe('https://a.org')
  })
  it('tells a channel without posts from a page it cannot read', () => {
    expect(parsePosts({ contents: {} })).toEqual({ posts: [], next: null })
    expect(() => parsePosts(tabs({ somethingNew: {} }))).toThrow(/may have changed/)
    expect(() => pageData('<html>', 'posts')).toThrow(/may have changed/)
  })
  it('asks for the next page with the version the first page named', async () => {
    const requests: [string, RequestInit][] = []
    const reader = new PostReader(async (url, init) => {
      requests.push([url, init])
      return init.method === 'POST' ? Response.json({ a: [thread({ postId: '2' })] }) : new Response(
        `"INNERTUBE_CLIENT_VERSION":"2.9"<script>var ytInitialData = ${JSON.stringify(tabs(thread({ postId: '1' }), more))};</script>`)
    })
    const first = await reader.read('@x', null)
    expect((await reader.read('@x', first.next)).posts.map((post) => post.id)).toEqual(['2'])
    expect(requests[0]![0]).toBe('https://www.youtube.com/%40x/posts?hl=en')
    expect(JSON.parse(requests[1]![1].body as string)).toMatchObject({ continuation: 'abc%3D', context: { client: { clientVersion: '2.9' } } })
  })
})
