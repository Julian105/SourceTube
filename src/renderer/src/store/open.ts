import { reactive } from 'vue'
import type { DownloadOptions } from '../../../shared/settings'
import type { VideoSummary } from '../../../shared/types'
import { go } from './navigation'
import { downloadById, libraryById, plain, store } from './state'

/** Videos that were clicked and are being looked up, after which their download starts. */
export const starting = reactive(new Set<string>())

export const download = (video: VideoSummary, overrides?: Partial<DownloadOptions>): Promise<void> =>
  window.api.startDownload(plain(video), overrides ? plain(overrides) : undefined)

/** For clicks on a video. Depending on the settings, this also downloads it. */
export async function openVideo(video: VideoSummary): Promise<void> {
  const { id } = video
  go({ name: 'video', video: plain(video) })
  // A file that has gone may be on a drive that is not connected, so that is left to you.
  if (!store.settings?.downloadOnOpen || video.live || starting.has(id) || libraryById.value.has(id) || downloadById.value.has(id)) return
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
