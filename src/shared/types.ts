import type { ConnectionMode, DownloadOptions } from './settings'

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
  /** Where to continue watching, in seconds. */
  position: number
  watched: boolean
}

export interface HistoryEntry {
  video: VideoSummary
  position: number
  /** Seen to the end (or nearly). */
  watched: boolean
  watchedAt: number
}

export interface ScanResult {
  added: number
  /** Known videos whose file was found in a new place. */
  relinked: number
  /** Video files without a YouTube ID in their name. */
  unrecognised: number
}

/** Progress of moving videos to another folder. */
export interface MoveState {
  running: boolean
  done: number
  total: number
  error: string | null
}

export type DownloadStatus = 'queued' | 'downloading' | 'processing' | 'paused' | 'error'

export interface DownloadProgress {
  /** 0 to 1, or null while the size is unknown. */
  progress: number | null
  downloadedBytes: number
  totalBytes: number | null
  speed: number | null
  eta: number | null
}

export interface DownloadState extends DownloadProgress {
  video: VideoSummary
  options: DownloadOptions
  status: DownloadStatus
  error: string | null
}

export interface FolderCheck {
  ok: boolean
  message: string | null
  freeBytes: number | null
}

export interface ConnectionStatus {
  mode: ConnectionMode
  up: boolean
  /** Nothing is allowed out until the connection is back. */
  blocked: boolean
  message: string | null
}

export interface PublicAddress {
  ip: string
  isTor: boolean
}

export interface NetworkInterface {
  name: string
  address: string
  likelyVpn: boolean
}

export type CommentSort = 'top' | 'new'

/** How many comments each press of "Show more" goes up to. yt-dlp starts from the beginning every time. */
export const COMMENT_LIMITS = [20, 60, 150, 300]

export interface VideoComment {
  id: string
  /** The comment this one replies to. */
  parent: string | null
  author: string
  text: string
  /** As YouTube words it, such as "2 years ago". */
  time: string
  likes: number
  byCreator: boolean
  pinned: boolean
}
