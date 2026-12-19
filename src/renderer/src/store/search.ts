import { reactive } from 'vue'
import { channelFromText } from '../../../shared/channel'
import type { VideoSummary } from '../../../shared/types'
import { thumbnailUrl, videoIdFromUrl } from '../../../shared/videoId'
import { go, openChannel } from './navigation'
import { openVideo } from './open'
import { errorText } from './state'

export const search = reactive({
  query: '',
  results: [] as VideoSummary[],
  page: 0,
  loading: false,
  more: false,
  error: ''
})

let searchNumber = 0

/** Searches, or opens the video or channel if the text is a link to one. */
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
  const channel = channelFromText(query)
  if (channel) return openChannel(channel)
  go({ name: 'search' })
  Object.assign(search, { query, results: [], page: 0 })
  await loadMore()
}

export async function loadMore(): Promise<void> {
  const number = ++searchNumber
  const page = search.page + 1
  search.loading = true
  search.error = ''
  try {
    const found = await window.api.search(search.query, page)
    if (number !== searchNumber) return // A newer search has started.
    const known = new Set(search.results.map((video) => video.id))
    search.results.push(...found.filter((video) => !known.has(video.id)))
    search.page = page
    search.more = found.length > 0 && page < 10
  } catch (error) {
    if (number === searchNumber) search.error = errorText(error)
  } finally {
    if (number === searchNumber) search.loading = false
  }
}
