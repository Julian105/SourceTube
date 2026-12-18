export const QUALITIES = ['best', '2160', '1440', '1080', '720', '480', 'audio'] as const
export type Quality = (typeof QUALITIES)[number]

export const VIDEO_FORMATS = ['compatible', 'smallest', 'webm', 'mkv'] as const
export type VideoFormat = (typeof VIDEO_FORMATS)[number]

export const AUDIO_FORMATS = ['m4a', 'mp3', 'opus'] as const
export type AudioFormat = (typeof AUDIO_FORMATS)[number]

export interface DownloadOptions {
  folder: string
  quality: Quality
  videoFormat: VideoFormat
  audioFormat: AudioFormat
  /** Take 60 fps when offered. Off by default: 30 fps files are much smaller. */
  prefer60fps: boolean
}

export interface Settings extends DownloadOptions {
  theme: 'dark' | 'light'
}

export interface VideoSummary {
  id: string
  title: string
  channel: string
  duration: number | null
  viewCount: number | null
  thumbnail: string
  live: boolean
}

export interface VideoDetails extends VideoSummary {
  description: string
  uploadDate: string | null
}

export interface LibraryVideo extends VideoDetails {
  filePath: string
  fileSize: number
  audioOnly: boolean
  downloadedAt: number
  /** The file was moved or deleted outside the app. */
  missing: boolean
}

export type DownloadStatus = 'queued' | 'downloading' | 'processing' | 'error'

export interface DownloadState {
  video: VideoSummary
  status: DownloadStatus
  /** 0 to 1, or null while the size is unknown. */
  progress: number | null
  downloadedBytes: number
  totalBytes: number | null
  speed: number | null
  eta: number | null
  error: string | null
}

export interface FolderCheck {
  ok: boolean
  message: string | null
  freeBytes: number | null
}

export interface Api {
  search(query: string, page: number): Promise<VideoSummary[]>
  details(id: string): Promise<VideoDetails>
  startDownload(video: VideoSummary, overrides?: Partial<DownloadOptions>): Promise<void>
  cancelDownload(id: string): Promise<void>
  downloads(): Promise<DownloadState[]>
  library(): Promise<LibraryVideo[]>
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>
  pickFolder(current: string): Promise<string | null>
  checkFolder(folder: string): Promise<FolderCheck>
  openExternally(id: string): Promise<void>
  showInFolder(id: string): Promise<void>
  toolVersion(): Promise<string>
  onDownloads(callback: (downloads: DownloadState[]) => void): () => void
  onLibraryChanged(callback: () => void): () => void
}
