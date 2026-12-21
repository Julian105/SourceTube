import { reactive } from 'vue'
import type { DownloadOptions } from '../../../shared/settings'
import type { Shown } from '../../../shared/api'
import type { VideoSummary } from '../../../shared/types'
import { go } from './navigation'
import { downloadById, libraryById, plain, store } from './state'
import { channelById } from './subscriptions'

/** Videos that were clicked and are being looked up, after which their download starts. */
export const starting = reactive(new Set<string>())

export const download = (video: VideoSummary, overrides?: Partial<DownloadOptions>): Promise<void> =>
  window.api.startDownload(plain(video), overrides ? plain(overrides) : undefined)

/** The ones that can be downloaded and are not already here or on their way. */
export const downloadable = (videos: VideoSummary[]): VideoSummary[] =>
  videos.filter((video) => !video.live && libraryById.value.get(video.id)?.missing !== false && !downloadById.value.has(video.id))

/** One after another, so that they are downloaded in this order. */
export async function downloadAll(videos: VideoSummary[]): Promise<void> {
  for (const video of downloadable(videos)) await download(video)
}

/** The video whose menu is open, and where it was right-clicked. */
export const menu = reactive({ open: null as { video: VideoSummary; x: number; y: number } | null })

/** For downloading without opening the page. Throws if it turns out to be a live stream. */
export async function downloadFromList(video: VideoSummary): Promise<void> {
  if (!downloadable([video]).length || starting.has(video.id)) return
  if (video.duration !== null) return download(video)
  starting.add(video.id)
  try {
    // Without a length it may be a live stream. If looking it up fails, the download says what is wrong.
    const details = await window.api.details(video.id).catch(() => video)
    if (details.live) throw new Error('This is a live stream, which cannot be downloaded.')
    await download(details)
  } finally {
    starting.delete(video.id)
  }
}

/** A click with the middle mouse button opens this in another window, where nothing starts downloading by itself. */
export function openElsewhere(event: MouseEvent, show: Shown): void {
  if (event.button !== 1) return
  event.preventDefault()
  event.stopPropagation()
  void window.api.newWindow(plain(show))
}

/** For clicks on a video. Depending on the settings, this also downloads it. */
export async function openVideo(video: VideoSummary): Promise<void> {
  const { id } = video
  go({ name: 'video', video: plain(video) })
  // A file that has gone may be on a drive that is not connected, so that is left to you.
  const never = channelById.value.get(video.channelId ?? '')?.neverDownload
  if (!store.settings?.downloadOnOpen || never || video.live || starting.has(id) || libraryById.value.has(id) || downloadById.value.has(id)) return
  starting.add(id)
  try {
    const details = await window.api.details(id) // Lists do not always say what is a live stream.
    if (!details.live) await download(details)
  } catch {
    // The page says what is wrong, and shows the download button again.
  } finally {
    starting.delete(id)
  }
}
