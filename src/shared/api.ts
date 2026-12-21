import type { DownloadOptions, Settings } from './settings'
import type {
  BackupResult, Chapter, ChannelOptions, ChannelPage, ChannelSummary, ChannelTab, CommentSort, CommentsPage, ConnectionStatus, DownloadState, FeedKind, FeedVideo, FolderCheck, HistoryEntry,
  ImportResult, LibraryVideo, MoveState, NetworkInterface, Playlist, PlaylistPage, PostsPage, PublicAddress, ScanResult, SubtitleTrack, Subscription, SubscriptionStatus, ToolCheck,
  VideoDetails, VideoSummary
} from './types'

/**
 * Everything the interface can ask the backend to do.
 * To add a function: declare it here, list its name in METHODS, implement it in main/ipc.ts.
 * The type checker complains until all three are done.
 */
export interface Methods {
  search(query: string, page: number): Promise<VideoSummary[]>
  searchChannels(query: string, page: number): Promise<ChannelSummary[]>
  /** A playlist on YouTube. */
  playlist(id: string, page: number): Promise<PlaylistPage>
  details(id: string): Promise<VideoDetails>
  /** "next" comes from the previous page. "shown" is how many comments there are so far, without replies. */
  comments(id: string, sort: CommentSort, next: string | null, shown: number, replies: boolean): Promise<CommentsPage>
  /** Replies to a comment, with its "repliesNext". */
  commentReplies(next: string): Promise<CommentsPage>
  library(): Promise<LibraryVideo[]>
  /** The subtitles inside a downloaded video. */
  subtitles(id: string): Promise<SubtitleTrack[]>
  /** The chapters inside a downloaded video. */
  chapters(id: string): Promise<Chapter[]>
  openExternally(id: string): Promise<void>
  showInFolder(id: string): Promise<void>
  /** Deletes the file from disk for good. */
  deleteVideo(id: string): Promise<void>
  /** Marks a downloaded video to never be deleted automatically, or takes that back. */
  setKeep(id: string, keep: boolean): Promise<void>
  /** Drops library entries whose file is gone. */
  forgetMissing(): Promise<void>
  /** Looks for videos in the download folder that the library does not know. Their details follow later. */
  scanFolder(): Promise<ScanResult>
  /** Moves the videos in this folder to the current download folder. Reports through the "move" event. */
  moveVideos(from: string): Promise<void>
  stopMoving(): Promise<void>

  playlists(): Promise<Playlist[]>
  playlistVideos(id: number): Promise<VideoSummary[]>
  /** Returns its ID. */
  createPlaylist(name: string): Promise<number>
  renamePlaylist(id: number, name: string): Promise<void>
  deletePlaylist(id: number): Promise<void>
  addToPlaylist(id: number, video: VideoSummary): Promise<void>
  removeFromPlaylist(id: number, videoId: string): Promise<void>

  /** Asks where to save subscriptions, playlists, history and settings. False: cancelled. */
  saveBackup(): Promise<boolean>
  /** Asks for such a file and adds what is in it. null: cancelled. */
  loadBackup(): Promise<BackupResult | null>

  history(): Promise<HistoryEntry[]>
  saveProgress(id: string, position: number, duration: number): Promise<void>
  /** The video that is open in the player is never deleted automatically. */
  setPlaying(id: string, playing: boolean): Promise<void>
  removeFromHistory(id: string): Promise<void>
  clearHistory(): Promise<void>

  /** The channel is given by its ID or @handle. */
  channel(ref: string, tab: ChannelTab, page: number): Promise<ChannelPage>
  /** Community posts, newest first. */
  posts(ref: string, next: string | null): Promise<PostsPage>
  subscriptions(): Promise<Subscription[]>
  /** Where the pictures of subscribed channels are, by channel ID. Ones that are missing are fetched if that is switched on. */
  channelPictures(): Promise<Record<string, string>>
  subscribe(id: string, name: string): Promise<void>
  unsubscribe(id: string): Promise<void>
  updateSubscription(id: string, patch: Partial<ChannelOptions>): Promise<void>
  /** Downloads the newest regular videos of a channel, without Shorts and streams. */
  downloadLatest(id: string, count: number): Promise<ImportResult>
  /** The newest videos of all subscribed channels. */
  feed(kind: FeedKind, limit: number, group?: string): Promise<FeedVideo[]>
  checkFeeds(): Promise<void>
  subscriptionStatus(): Promise<SubscriptionStatus>
  /** Reads FreeTube's own file, or asks for one. null: cancelled. */
  importFreeTube(): Promise<ImportResult | null>

  downloads(): Promise<DownloadState[]>
  startDownload(video: VideoSummary, overrides?: Partial<DownloadOptions>): Promise<void>
  pauseDownload(id: string): Promise<void>
  /** Continues a paused download, or retries a failed one. */
  resumeDownload(id: string): Promise<void>
  /** Removes it from the queue, along with its partial files. */
  cancelDownload(id: string): Promise<void>

  /** Opens another window, showing this video or page. */
  newWindow(show?: Shown): Promise<void>

  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>
  pickFolder(current: string): Promise<string | null>
  checkFolder(folder: string): Promise<FolderCheck>
  toolVersion(): Promise<string>
  checkTools(): Promise<ToolCheck>
  /** Says what is wrong with extra yt-dlp arguments, or null. */
  checkExtraArgs(args: string): Promise<string | null>

  connectionStatus(): Promise<ConnectionStatus>
  networkInterfaces(): Promise<NetworkInterface[]>
  /** Asks check.torproject.org which address the outside world sees. */
  publicAddress(): Promise<PublicAddress>
}

export const METHODS = Object.keys({
  search: 1, searchChannels: 1, playlist: 1, details: 1, comments: 1, commentReplies: 1, library: 1, subtitles: 1, chapters: 1, openExternally: 1, showInFolder: 1,
  deleteVideo: 1, setKeep: 1, forgetMissing: 1, scanFolder: 1, moveVideos: 1, stopMoving: 1,
  playlists: 1, playlistVideos: 1, createPlaylist: 1, renamePlaylist: 1, deletePlaylist: 1, addToPlaylist: 1, removeFromPlaylist: 1,
  saveBackup: 1, loadBackup: 1, history: 1, saveProgress: 1, setPlaying: 1, removeFromHistory: 1, clearHistory: 1,
  channel: 1, posts: 1, subscriptions: 1, channelPictures: 1, subscribe: 1, unsubscribe: 1, updateSubscription: 1, downloadLatest: 1,
  feed: 1, checkFeeds: 1, subscriptionStatus: 1, importFreeTube: 1,
  downloads: 1, startDownload: 1, pauseDownload: 1, resumeDownload: 1, cancelDownload: 1,
  newWindow: 1, getSettings: 1, setSettings: 1, pickFolder: 1, checkFolder: 1, toolVersion: 1, checkTools: 1, checkExtraArgs: 1,
  connectionStatus: 1, networkInterfaces: 1, publicAddress: 1
} satisfies Record<keyof Methods, 1>) as (keyof Methods)[]

/** Messages the backend sends on its own. */
export interface Events {
  downloads: DownloadState[]
  library: null
  connection: ConnectionStatus
  move: MoveState
  subscriptions: SubscriptionStatus
  /** Channels or their videos changed. */
  feed: null
  /** Another picture of a channel was fetched. These are all of them. */
  channelPictures: Record<string, string>
  /** Your own playlists changed. */
  playlists: null
  /** Changed, perhaps in another window. */
  settings: Settings
  /** A notification was clicked, or the window was opened for this. null: show the subscriptions. */
  show: Shown | null
}

/** The pages in the side bar. */
export const MENU_PAGES = ['subscriptions', 'search', 'downloads', 'library', 'playlists', 'history', 'settings'] as const
export type MenuPage = (typeof MENU_PAGES)[number]
/** What a window can be asked to show. */
export type Shown = VideoSummary | MenuPage

export interface Api extends Methods {
  on<K extends keyof Events>(event: K, callback: (data: Events[K]) => void): void
}
