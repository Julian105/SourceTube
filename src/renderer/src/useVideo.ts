import { computed, type ComputedRef } from 'vue'
import type { DownloadState, LibraryVideo } from '../../shared/types'
import { downloadById, libraryById } from './store'

/** Where a video stands: saved on disk, in the download queue, or neither. */
export function useVideo(id: () => string): {
  saved: ComputedRef<LibraryVideo | null>
  current: ComputedRef<DownloadState | null>
} {
  return {
    saved: computed(() => {
      const video = libraryById.value.get(id())
      return video && !video.missing ? video : null
    }),
    current: computed(() => downloadById.value.get(id()) ?? null)
  }
}
