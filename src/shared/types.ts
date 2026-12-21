import type { ConnectionMode, DownloadOptions, Quality, VideoFormat } from './settings'

export interface VideoSummary {
  id: string
  title: string
  channel: string
  /** Missing for videos saved before channels were supported. */
  channelId?: string
  duration: number | null
  viewCount: number | null
  thumbnail: string
  live: boolean
  /** When it was uploaded. Only known in lists from YouTube, and there often only roughly. */
  published?: number
}

export interface VideoDetails extends VideoSummary {
  description: string
  uploadDate: string | null
}

export interface LibraryVideo extends VideoDetails {
  filePath: string
  /** The download folder it belongs to. The file may be in a channel's folder inside it. */
  folder: string
  fileSize: number
  audioOnly: boolean
  downloadedAt: number
  /** Fetched by auto-download, not chosen by hand. */
  auto?: boolean
  /** Fetched for being among the newest of the whole feed. */
  fromFeed?: boolean
  /** Marked to never be deleted automatically. */
  keep?: boolean
  /** The file was moved or deleted outside the app. */
  missing: boolean
  /** Where to continue watching, in seconds. */
  position: number
  watched: boolean
  watchedAt?: number | null
}

/** One of your own playlists. */
export interface Playlist {
  id: number
  name: string
  videoIds: string[]
}

/** How much was taken over from a backup. */
export interface BackupResult {
  channels: number
  history: number
  playlists: number
}

export interface Chapter {
  /** In seconds. */
  start: number
  title: string
}

export interface SubtitleCue {
  start: number
  end: number
  text: string
}

export interface SubtitleTrack {
  /** As stored in the file, such as "eng". */
  language: string
  cues: SubtitleCue[]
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
  /** Added by auto-download. */
  auto: boolean
  status: DownloadStatus
  error: string | null
  /** How often it was tried again without being asked. */
  retries: number
  /** When a failed automatic download is tried again. null: not by itself. */
  retryAt: number | null
}

/** Programs SourceTube needs on the system. */
export interface ToolCheck {
  missing: string[]
  /** Missing too, but not essential. */
  recommended: string[]
  /** The command that installs them here, if known. */
  install: string | null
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

/** Only for yt-dlp, which starts from the beginning every time: how many comments each press of "Show more" goes up to. */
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
  replyCount: number
  /** For loading its replies, or more of them. */
  repliesNext: string | null
}

export interface CommentsPage {
  comments: VideoComment[]
  /** For loading the next page. */
  next: string | null
  source: 'youtube' | 'yt-dlp'
}

export const CHANNEL_TABS = ['videos', 'shorts', 'streams'] as const
export type ChannelTab = (typeof CHANNEL_TABS)[number]

export interface ChannelPage {
  /** Empty if it could not be determined. */
  id: string
  name: string
  description: string
  videos: VideoSummary[]
  more: boolean
}

/** A channel in the search results. */
export interface ChannelSummary {
  id: string
  name: string
  /** Such as "@Blender". May be empty, like the picture. */
  handle: string
  picture: string
  subscribers: number | null
  description: string
}

/** Part of a playlist on YouTube. */
export interface PlaylistPage {
  title: string
  channel: string
  channelId: string
  /** How many videos it has altogether, including ones that are private or were deleted. */
  total: number | null
  videos: VideoSummary[]
  more: boolean
}

/** A community post. Times and numbers are as YouTube words them. */
export interface Post {
  id: string
  author: string
  text: string
  time: string
  likes: string
  pictures: string[]
  video: VideoSummary | null
  /** Title of a linked playlist. */
  playlist: string | null
  poll: { choices: string[]; votes: string } | null
}

export interface PostsPage {
  posts: Post[]
  /** Asks for the following page. null: that was all. */
  next: string | null
}

/** What can be set for each subscribed channel. */
export interface ChannelOptions {
  /** Download new videos automatically. */
  auto: boolean
  /** null: use the normal settings. */
  quality: Quality | null
  videoFormat: VideoFormat | null
  skipShorts: boolean
  /** 0: no limit. */
  maxMinutes: number
  /** Names of the groups it is in, chosen by you. */
  groups: string[]
  /** Delete older automatic downloads once watched. 0: keep all. */
  keepNewest: number
  /** Nothing of it is downloaded unless you ask for it yourself: not by itself, nor among the newest of the feed, nor on opening. */
  neverDownload: boolean
}

export interface Subscription extends ChannelOptions {
  id: string
  name: string
  /** Why the last check failed. */
  error: string | null
}

export interface FeedVideo extends VideoSummary {
  published: number
  short: boolean
}

export type FeedKind = 'videos' | 'shorts'

export interface SubscriptionStatus {
  checking: boolean
  done: number
  total: number
  lastCheck: number | null
  /** Why automatic downloads are waiting. */
  hold: string | null
}

export interface ImportResult {
  added: number
  known: number
}

/** For downloading the latest videos, and for keeping only the newest. */
export const LATEST_COUNTS = [1, 3, 5, 10]
