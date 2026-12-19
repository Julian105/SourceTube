import { reactive } from 'vue'
import { channelFromText } from '../../../shared/channel'
import type { ChannelSummary, VideoSummary } from '../../../shared/types'
import { playlistFromUrl, thumbnailUrl, videoIdFromUrl } from '../../../shared/videoId'
import { go, openChannel } from './navigation'
import { openVideo } from './open'
import { errorText } from './state'

interface Results<T> {
  query: string
  results: T[]
  page: number
  loading: boolean
  more: boolean
  error: string
}
const empty = <T>(query = ''): Results<T> => ({ query, results: [], page: 0, loading: false, more: false, error: '' })

export const search = reactive(empty<VideoSummary>()) as Results<VideoSummary>
export const channelSearch = reactive(empty<ChannelSummary>()) as Results<ChannelSummary>

let searchNumber = 0

/** Searches, or opens the video, channel or playlist if the text is a link to one. */
export async function runSearch(text: string): Promise<void> {
  const query = text.trim()
  if (!query) return
  const id = videoIdFromUrl(query)
  if (id) {
    void openVideo({
      id, title: '', channel: '', duration: null, viewCount: null, live: false, thumbnail: thumbnailUrl(id)
    })
    return
  }
  const playlist = playlistFromUrl(query)
  if (playlist) return go({ name: 'playlist', id: playlist })
  const channel = channelFromText(query)
  if (channel) return openChannel(channel)
  go({ name: 'search' })
  searchNumber++ // Answers to the previous search are no longer wanted.
  Object.assign(search, empty(query))
  Object.assign(channelSearch, empty(query))
  await loadMore()
}

async function load<T extends { id: string }>(list: Results<T>, ask: (query: string, page: number) => Promise<T[]>): Promise<void> {
  if (list.loading) return
  const number = searchNumber
  const page = list.page + 1
  list.loading = true
  list.error = ''
  try {
    const found = await ask(list.query, page)
    if (number !== searchNumber) return // A newer search has started.
    const known = new Set(list.results.map((item) => item.id))
    list.results.push(...found.filter((item) => !known.has(item.id)))
    list.page = page
    list.more = found.length > 0 && page < 10
  } catch (error) {
    if (number === searchNumber) list.error = errorText(error)
  } finally {
    if (number === searchNumber) list.loading = false
  }
}
export const loadMore = (): Promise<void> => load(search, (query, page) => window.api.search(query, page))
export const loadMoreChannels = (): Promise<void> => load(channelSearch, (query, page) => window.api.searchChannels(query, page))

/** Channels are a separate request, so they are only fetched when you want to see them. */
export async function showChannels(): Promise<void> {
  if (!channelSearch.page) await loadMoreChannels()
}
