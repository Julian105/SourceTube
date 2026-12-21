import { join } from 'node:path'
import { parseLanguages, type DownloadOptions, type Settings } from '../shared/settings'
import type { ChannelSummary, CommentSort, VideoComment, VideoDetails, VideoSummary } from '../shared/types'
import { thumbnailUrl } from '../shared/videoId'

export const INFO_PREFIX = 'ST-INFO|'
export const PROGRESS_PREFIX = 'ST-PROGRESS|'
export const FILE_PREFIX = 'ST-FILE|'

const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

type Json = Record<string, any>

export function parseSummary(entry: Json): VideoSummary {
  return {
    id: str(entry.id),
    title: str(entry.title) || 'Untitled video',
    channel: str(entry.channel) || str(entry.uploader),
    channelId: str(entry.channel_id),
    duration: num(entry.duration),
    viewCount: num(entry.view_count),
    thumbnail: thumbnailUrl(str(entry.id)),
    live: ['is_live', 'is_upcoming', 'post_live'].includes(entry.live_status)
  }
}

/** Without this, yt-dlp leaves the dates out of lists. It needs no extra request. */
export const LIST_ARGS = ['--flat-playlist', '-J', '--extractor-args', 'youtubetab:approximate_date']

const HOUR = 3_600_000
const DAY = 24 * HOUR

/**
 * YouTube's lists only say "3 weeks ago". yt-dlp turns that into a time and rounds it to the nearest day, hour or minute,
 * which can make it too recent: "1 year ago" would become "12 months ago". This moves it back far enough to stay true.
 */
export function listedDate(timestamp: unknown, now = Date.now()): number | undefined {
  const time = (num(timestamp) ?? 0) * 1000
  if (time <= 0 || time > now + DAY / 2) return undefined // Unknown, or not out yet.
  const age = now - time
  if (time % DAY === 0 && age >= DAY / 2) return time - DAY / 2 - (age > 50 * DAY ? DAY : 0) // Two months can have 59 days.
  return time - (time % HOUR === 0 ? HOUR / 2 : 30_000)
}

/** A video in a list, such as search results. */
export function parseListed(entry: Json): VideoSummary {
  const video = parseSummary(entry)
  const published = video.live ? undefined : listedDate(entry.timestamp)
  return published === undefined ? video : { ...video, published }
}

const PICTURE = /^https:\/\/[\w.-]+\.(ggpht|googleusercontent)\.com\//

export function parseChannel(entry: Json): ChannelSummary {
  const picture = str(((entry.thumbnails ?? []) as Json[]).at(-1)?.url).replace(/^\/\//, 'https://')
  return {
    id: str(entry.id),
    name: str(entry.title) || str(entry.channel),
    handle: str(entry.uploader_id),
    picture: PICTURE.test(picture) ? picture : '',
    subscribers: num(entry.channel_follower_count),
    description: str(entry.description)
  }
}

export function parseDetails(entry: Json): VideoDetails {
  const date = /^(\d{4})(\d\d)(\d\d)$/.exec(str(entry.upload_date))
  return {
    ...parseSummary(entry),
    description: str(entry.description),
    uploadDate: date ? `${date[1]}-${date[2]}-${date[3]}` : null
  }
}

const REPLIES_PER_COMMENT = 5

export function commentArgs(id: string, sort: CommentSort, limit: number, replies: boolean): string[] {
  const perComment = replies ? REPLIES_PER_COMMENT : 0
  // In this order: everything, comments, replies, replies for each comment.
  const max = [limit * (1 + perComment), limit, limit * perComment, perComment].join(',')
  return [
    '-J', '--no-playlist', '--skip-download', '--ignore-no-formats-error', '--write-comments',
    '--extractor-args', `youtube:max_comments=${max};comment_sort=${sort}`,
    '--', `https://www.youtube.com/watch?v=${id}`
  ]
}

export function parseComments(entry: Json): VideoComment[] {
  return ((entry.comments ?? []) as Json[]).map((comment) => ({
    id: str(comment.id),
    parent: comment.parent && comment.parent !== 'root' ? str(comment.parent) : null,
    author: str(comment.author) || 'Unknown',
    text: str(comment.text),
    time: str(comment._time_text),
    likes: num(comment.like_count) ?? 0,
    byCreator: comment.author_is_uploader === true,
    pinned: comment.is_pinned === true,
    replyCount: 0, // Unknown, and they can only be fetched along with the comments.
    repliesNext: null
  }))
}

/** Format selection. Sorting (-S) never fails: it takes the closest match there is. */
export function formatArgs(o: DownloadOptions): string[] {
  if (o.quality === 'audio') {
    const codec = o.audioFormat === 'opus' ? 'opus' : 'aac'
    return ['-f', 'ba/b', '-S', `lang,channels:2,acodec:${codec}`, '-x', '--audio-format', o.audioFormat]
  }
  const size = o.quality === 'best' ? 'res' : `res:${o.quality}`
  const fps = o.prefer60fps ? 'fps' : 'fps:30'
  const codecs = {
    compatible: 'vcodec:h264,channels:2,acodec:aac',
    smallest: 'vcodec:av01,channels:2,acodec:opus',
    webm: 'vcodec:vp9,channels:2,acodec:opus',
    mkv: 'channels:2'
  }[o.videoFormat]
  const container = { compatible: 'mp4/mkv', smallest: 'webm/mkv', webm: 'webm/mkv', mkv: 'mkv' }[o.videoFormat]
  // AV1 at 60 fps is usually still smaller than VP9 at 30, so there the codec comes first.
  const order = o.videoFormat === 'smallest' ? `${codecs},${fps}` : `${fps},${codecs}`
  const args = ['-f', 'bv+ba/b', '-S', `lang,${size},${order},proto`, '--merge-output-format', container]
  // A ready-made single file is never merged, so MKV has to be asked for separately.
  return o.videoFormat === 'mkv' ? [...args, '--remux-video', 'mkv'] : args
}

/** Settings that apply to everything yt-dlp does. */
export function networkArgs(s: Settings): string[] {
  return [
    '--retries', String(s.retries), '--fragment-retries', String(s.retries), '--socket-timeout', '30',
    ...(s.speedLimit ? ['--limit-rate', `${s.speedLimit}M`] : []),
    ...(s.cookiesFrom === 'off' ? [] : ['--cookies-from-browser', s.cookiesFrom])
  ]
}

/** What goes into the file besides picture and sound. */
export function embedArgs(o: DownloadOptions): string[] {
  const args = o.embedMetadata ? ['--embed-metadata'] : [] // Includes the chapters.
  const audio = o.quality === 'audio'
  // WebM cannot hold a thumbnail, and M4A and Opus need an extra Python module (mutagen) for it. yt-dlp would fail.
  const canHoldThumbnail = audio ? o.audioFormat === 'mp3' : o.videoFormat === 'compatible' || o.videoFormat === 'mkv'
  if (o.embedThumbnail && canHoldThumbnail) args.push('--embed-thumbnail', '--convert-thumbnails', 'jpg')
  const languages = parseLanguages(o.subtitles) ?? []
  if (languages.length && !audio) {
    args.push(
      '--write-subs', ...(o.autoCaptions ? ['--write-auto-subs'] : []),
      // "en" also finds "en-US".
      '--sub-langs', languages.map((language) => (language.includes('-') ? language : `${language}(-[A-Z]{2})?`)).join(','),
      // Automatic captions repeat every line in VTT, but not in SRT. WebM can only hold VTT.
      '--sub-format', 'srt/vtt/best', '--convert-subs', 'vtt',
      '--embed-subs', '--compat-options', 'no-keep-subs',
      '--ignore-errors' // A video without its subtitles is better than none. Other errors still count.
    )
  }
  return args
}

// Names must not start with a dot: that would hide the file, and a channel called ".." would lead out of the folder.
// So yt-dlp makes cleaned copies of the two names first. If nothing is left, the template's own words are used.
const WITHOUT_DOTS = String.raw`(?s)^[.\s]*(?P<%>[^.\s].*)`
const CLEAN = [
  '--parse-metadata', `%(title)s:${WITHOUT_DOTS.replace('%', 'st_title')}`,
  '--parse-metadata', `%(channel,uploader|)s:${WITHOUT_DOTS.replace('%', 'st_channel')}`
]
const DATE = '%(upload_date>%Y-%m-%d)s'
const CHANNEL = '%(st_channel|Unknown channel)'
const TITLE = '%(st_title|Untitled)'
/** Cut to fit: file systems allow 255 bytes, and yt-dlp adds endings while it works. */
const NAMES: Record<DownloadOptions['fileName'], string> = {
  title: `${TITLE}.150B`,
  'channel-title': `${CHANNEL}.50B - ${TITLE}.120B`,
  'date-title': `${DATE} ${TITLE}.120B`,
  'date-channel-title': `${DATE} ${CHANNEL}.50B - ${TITLE}.120B`
}
export const nameArgs = (o: DownloadOptions): string[] =>
  [...CLEAN, '-o', `${o.channelFolders ? `${CHANNEL}.80B/` : ''}${NAMES[o.fileName]} [%(id)s].%(ext)s`]

export const tempFolder = (folder: string, id: string): string => join(folder, '.incomplete', id)

export function downloadArgs(id: string, o: DownloadOptions, extra: string[] = []): string[] {
  const progress = ['status', 'downloaded_bytes', 'total_bytes', 'total_bytes_estimate', 'speed', 'eta']
    .map((field) => `%(progress.${field})s`)
    .join('|')
  return [
    ...formatArgs(o), ...embedArgs(o),
    ...extra, // Can change the choices above, but not what follows.
    '--no-playlist', '--no-simulate', '--quiet', '--progress', '--newline', '--no-mtime',
    '--progress-template', `download:${PROGRESS_PREFIX}${progress}`,
    '--print', `before_dl:${INFO_PREFIX}%()j`,
    '--print', `after_move:${FILE_PREFIX}%(filepath)s`,
    '-P', `home:${o.folder}`,
    '-P', `temp:${tempFolder(o.folder, id)}`,
    ...nameArgs(o),
    '--', `https://www.youtube.com/watch?v=${id}`
  ]
}

/** Total size of all parts (video and audio are separate downloads). */
export function expectedBytes(info: Json): number | null {
  const parts: Json[] = info.requested_formats ?? info.requested_downloads ?? [info]
  let total = 0
  for (const part of parts) {
    const size = num(part.filesize) ?? num(part.filesize_approx)
    if (size === null) return null
    total += size
  }
  return total || null
}

export interface ProgressLine {
  finished: boolean
  downloaded: number
  total: number | null
  speed: number | null
  eta: number | null
}

export function parseProgress(line: string): ProgressLine | null {
  if (!line.startsWith(PROGRESS_PREFIX)) return null
  const [status, downloaded, total, estimate, speed, eta] = line.slice(PROGRESS_PREFIX.length).split('|')
  const parse = (text?: string): number | null => {
    const value = Number.parseFloat(text ?? '')
    return Number.isFinite(value) ? value : null
  }
  return {
    finished: status === 'finished',
    downloaded: parse(downloaded) ?? 0,
    total: parse(total) ?? parse(estimate),
    speed: parse(speed),
    eta: parse(eta)
  }
}

export const isBotCheck = (stderr: string): boolean => /not a bot/i.test(stderr)

const PERMANENT = /private|members|join this channel|removed|unavailable|not available|terminated|confirm your age|age-restricted/i
/** YouTube words its rate limit like a missing video. */
const TEMPORARY = /bot check|try again|limit|rejected the download/i
/** Whether trying the same video again later is pointless. */
export const isPermanent = (error: string): boolean => PERMANENT.test(error) && !TEMPORARY.test(error)

/** Turns yt-dlp's stderr into one readable sentence. */
export function readableError(stderr: string): string {
  // Mistakes in the arguments start with "yt-dlp: error:" and are followed by a hint.
  const errors = stderr.split('\n').filter((line) => /^(ERROR|yt-dlp: error):/.test(line))
  const last = (errors.at(-1) ?? stderr.trim().split('\n').at(-1) ?? '').replace(/^(?:ERROR|yt-dlp: error):\s*(\[[^\]]+\]\s*)?([\w-]{11}:\s*)?/, '')
  if (isBotCheck(last)) return 'YouTube is asking for a bot check and refused this request. Try again later.'
  if (/HTTP Error 429|too many requests/i.test(last)) return 'YouTube is limiting requests from your connection. Try again later.'
  if (/cookies/i.test(last) && /could not|failed|unsupported|permission/i.test(last)) return `The browser's cookies could not be read. (${last})`
  if (/Tunnel connection failed|name resolution|failed to resolve|network is unreachable|connection refused|timed out/i.test(last))
    return 'Could not reach YouTube. Check your connection.'
  if (/no space left/i.test(last)) return 'The disk is full.'
  if (/HTTP Error 403|nsig|signature extraction|requested format is not available/i.test(last))
    return `YouTube rejected the download. Updating yt-dlp often fixes this. (${last})`
  return last || 'yt-dlp stopped without giving a reason.'
}
