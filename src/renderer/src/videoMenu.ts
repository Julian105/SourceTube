import type { DownloadState, DownloadStatus, VideoSummary } from '../../shared/types'

export type QueueAction = 'pauseDownload' | 'resumeDownload' | 'cancelDownload'
export type MenuAction = 'download' | 'keep' | 'allowDeleting' | 'askDelete' | 'deleteVideo' | 'close' | QueueAction
export interface MenuEntry<Action = MenuAction> {
  label: string
  /** null: only says why there is nothing to click. */
  action: Action | null
  danger?: boolean
}

/** What can be done with a video in the download queue. */
export function queueActions(status: DownloadStatus): (MenuEntry<QueueAction> & { action: QueueAction })[] {
  const cancel = { label: status === 'error' ? 'Remove' : 'Cancel', action: 'cancelDownload' } as const
  if (status === 'queued' || status === 'downloading') return [{ label: 'Pause', action: 'pauseDownload' }, cancel]
  if (status === 'paused') return [{ label: 'Resume', action: 'resumeDownload' }, cancel]
  if (status === 'error') return [{ label: 'Try again', action: 'resumeDownload' }, cancel]
  return [cancel]
}

/** The menu for a right click on a video. To add an entry, add it here and say in VideoMenu.vue what it does. */
export function menuEntries(video: VideoSummary, state: { saved: boolean; keep: boolean; asking: boolean; starting: boolean; current: DownloadState | null }): MenuEntry[] {
  if (state.current) return queueActions(state.current.status).map(({ label, action }) => ({ label: label === 'Try again' ? label : `${label} download`, action }))
  if (state.saved && state.asking) {
    // Cancel comes first, because the first entry gets the focus: pressing Enter twice must not delete anything.
    return [{ label: 'Delete the file for good?', action: null }, { label: 'Cancel', action: 'close' }, { label: 'Delete', action: 'deleteVideo', danger: true }]
  }
  if (state.saved) {
    const mark = state.keep ? { label: 'Allow automatic deletion', action: 'allowDeleting' } as const : { label: 'Never delete automatically', action: 'keep' } as const
    return [mark, { label: 'Delete video', action: 'askDelete' }]
  }
  if (state.starting) return [{ label: 'Starting the download…', action: null }]
  if (video.live) return [{ label: 'Live streams cannot be downloaded', action: null }]
  return [{ label: 'Download', action: 'download' }]
}

/** Where a menu opens along one axis: at the mouse, but never beyond the edge of the window. */
export const placeMenu = (mouse: number, size: number, available: number, gap = 8): number =>
  Math.max(gap, Math.min(mouse, available - size - gap))
