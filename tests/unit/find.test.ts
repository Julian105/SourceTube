import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseChannel } from '../../src/main/ytdlpFormat'
import { channelSearch, loadMoreChannels, nav, runSearch, showChannels } from '../../src/renderer/src/store'
import { playlistFromUrl } from '../../src/shared/videoId'

const A = `UC${'a'.repeat(22)}`

describe('channels in search results', () => {
  it('reads what yt-dlp says about one', () => {
    expect(parseChannel({
      id: A, title: 'Blender', uploader_id: '@blender', channel_follower_count: 727000, description: null,
      thumbnails: [{ url: '//yt3.ggpht.com/small=s88', width: 88 }, { url: '//yt3.ggpht.com/big=s176', width: 176 }]
    })).toEqual({ id: A, name: 'Blender', handle: '@blender', picture: 'https://yt3.ggpht.com/big=s176', subscribers: 727000, description: '' })
  })
  it('does without a picture, and takes none from elsewhere', () => {
    const picture = (url?: string): string => parseChannel({ id: A, thumbnails: url ? [{ url }] : undefined }).picture
    expect([picture(), picture('https://evil.com/x.png'), picture('javascript:1'), picture('https://yt3.googleusercontent.com/x')])
      .toEqual(['', '', '', 'https://yt3.googleusercontent.com/x'])
  })
})

describe('the Channels tab of a search', () => {
  const api = { search: vi.fn(async () => []), searchChannels: vi.fn(async (_query: string, page: number) => [{ id: `${A}${page}` }, { id: A }]) }
  beforeEach(() => {
    vi.stubGlobal('window', { api })
    vi.clearAllMocks()
  })
  it('asks YouTube only when it is opened, and once per search', async () => {
    await runSearch('blender')
    expect(api.searchChannels).not.toHaveBeenCalled()
    await showChannels()
    await showChannels()
    expect(api.searchChannels.mock.calls).toEqual([['blender', 1]])
    await loadMoreChannels()
    expect(channelSearch.results.map((channel) => channel.id)).toEqual([`${A}1`, A, `${A}2`])
    await runSearch('other')
    expect(channelSearch.results).toEqual([])
    await showChannels()
    expect(api.searchChannels).toHaveBeenLastCalledWith('other', 1)
  })
})

describe('playlist links', () => {
  it('are recognised', () => {
    expect(playlistFromUrl(' https://www.youtube.com/playlist?list=PLa1F2ddGya_-UvuAqHAksYnB0qL9yWDO6&si=x ')).toBe('PLa1F2ddGya_-UvuAqHAksYnB0qL9yWDO6')
    expect(playlistFromUrl('youtube.com/playlist?list=PLa1F2ddGya_-')).toBe('PLa1F2ddGya_-')
    for (const text of ['https://evil.com/playlist?list=PLa1F2ddGya_-', 'https://youtube.com/playlist?list=../x', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=PLa1F2ddGya_-', 'playlist'])
      expect(playlistFromUrl(text)).toBeNull()
  })
  it('open the playlist', async () => {
    await runSearch('https://www.youtube.com/playlist?list=PLa1F2ddGya_-')
    expect(nav.page).toEqual({ name: 'playlist', id: 'PLa1F2ddGya_-' })
  })
})
