import { computed, reactive, toRaw } from 'vue'
import type { Settings } from '../../../shared/settings'
import type { ConnectionStatus, DownloadState, LibraryVideo, MoveState, Playlist } from '../../../shared/types'

/** What the backend last told us. */
export const store = reactive({
  settings: null as Settings | null,
  connection: null as ConnectionStatus | null,
  downloads: [] as DownloadState[],
  library: [] as LibraryVideo[],
  playlists: [] as Playlist[],
  move: null as MoveState | null
})

export const libraryById = computed(() => new Map(store.library.map((video) => [video.id, video])))
export const downloadById = computed(() => new Map(store.downloads.map((item) => [item.video.id, item])))

/** Electron wraps errors from the main process in a technical prefix. */
export const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')

/** Vue's reactive objects cannot be sent to the backend as they are. */
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(toRaw(value))) as T
