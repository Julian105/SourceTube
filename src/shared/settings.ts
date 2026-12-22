import { extraArgsProblem } from './extraArgs'

/**
 * Every setting is defined here, once: its default and which values are allowed.
 * To add one, add a line below and a field in the settings screen.
 */
export const QUALITIES = ['best', '2160', '1440', '1080', '720', '480', 'audio'] as const
export const VIDEO_FORMATS = ['compatible', 'smallest', 'webm', 'mkv'] as const
export const AUDIO_FORMATS = ['m4a', 'mp3', 'opus'] as const
/** Every pattern is followed by the video ID, which is how "Scan folder" recognises videos. */
export const FILE_NAMES = ['title', 'channel-title', 'date-title', 'date-channel-title'] as const
export const THEMES = ['dark', 'light', 'solarized-dark', 'solarized-light', 'gruvbox', 'nord', 'dracula', 'catppuccin', 'system'] as const
/** The least width of a video in lists, in pixels. */
export const VIDEO_SIZES = [180, 220, 300, 400, 520] as const
/** How many videos the subscription feed shows at first, and how many "Show more" adds. */
export const FEED_SIZES = [12, 30, 60, 120, 240] as const
/** How many of the newest feed videos are downloaded by themselves. */
export const FEED_DOWNLOADS = [0, 5, 10, 20, 30, 50, 100] as const
export const DELETE_DAYS = [0, 1, 3, 7, 14, 30, 90] as const
export const CONNECTIONS = ['direct', 'tor', 'vpn', 'proxy'] as const
export const COOKIE_BROWSERS = ['off', 'firefox', 'chromium', 'chrome', 'brave', 'edge', 'opera', 'vivaldi'] as const

export type Quality = (typeof QUALITIES)[number]
export type VideoFormat = (typeof VIDEO_FORMATS)[number]
export type AudioFormat = (typeof AUDIO_FORMATS)[number]
export type FileName = (typeof FILE_NAMES)[number]
export type Theme = (typeof THEMES)[number]
export type ConnectionMode = (typeof CONNECTIONS)[number]

interface Definition<T> {
  default: T
  valid: (value: unknown) => boolean
}

const choice = <T extends string | number>(values: readonly T[], fallback: NoInfer<T>): Definition<T> => ({
  default: fallback,
  valid: (value) => values.includes(value as T)
})
const flag = (fallback: boolean): Definition<boolean> => ({ default: fallback, valid: (v) => typeof v === 'boolean' })
const number = (fallback: number, min: number, max: number): Definition<number> => ({
  default: fallback,
  valid: (v) => typeof v === 'number' && v >= min && v <= max
})
const text = (fallback: string, valid: (value: string) => boolean): Definition<string> => ({
  default: fallback,
  valid: (v) => typeof v === 'string' && valid(v)
})

export function parseHostPort(value: string): { host: string; port: number } | null {
  const match = /^([\w.-]+|\[[\da-f:]+\]):(\d{1,5})$/i.exec(value)
  const port = Number(match?.[2])
  return match && port > 0 && port < 65536 ? { host: match[1]!.replace(/^\[|\]$/g, ''), port } : null
}

export function parseProxyUrl(value: string): URL | null {
  if (!/^(socks5h?|http):\/\//i.test(value)) return null
  try {
    const url = new URL(value)
    // SOCKS5 sends the length of each as a single byte. Decoding fails for a lone percent sign.
    const fits = [url.username, url.password].every((part) => new TextEncoder().encode(decodeURIComponent(part)).length < 256)
    return fits && url.hostname && (url.port || url.protocol === 'http:') ? url : null
  } catch {
    return null
  }
}

const LANGUAGE = /^[a-z]{2,3}(-[a-z]{2,4})?$/i
/** yt-dlp compares codes exactly: en, pt-BR, zh-Hans. */
const languageCode = (text: string): string => {
  const [language = '', rest = ''] = text.toLowerCase().split('-')
  const region = rest.length === 2 ? rest.toUpperCase() : rest.charAt(0).toUpperCase() + rest.slice(1)
  return rest ? `${language}-${region}` : language
}
/** "en, de" becomes ["en", "de"]. null: something else is in there. */
export function parseLanguages(value: string): string[] | null {
  const languages = value.split(/[\s,]+/).filter(Boolean)
  return languages.length <= 10 && languages.every((language) => LANGUAGE.test(language)) ? languages.map(languageCode) : null
}

const definitions = {
  // Downloads. The folder default is set at startup, because it depends on the user.
  folder: text('', (v) => v.startsWith('/')),
  quality: choice(QUALITIES, '720'),
  videoFormat: choice(VIDEO_FORMATS, 'compatible'),
  audioFormat: choice(AUDIO_FORMATS, 'm4a'),
  /** Off by default: 30 fps files are much smaller. */
  prefer60fps: flag(false),
  /** Language codes such as "en, de". Empty: no subtitles. */
  subtitles: text('', (v) => parseLanguages(v) !== null),
  /** Use YouTube's automatic captions where nobody wrote subtitles. */
  autoCaptions: flag(false),

  // Files
  fileName: choice(FILE_NAMES, 'title'),
  channelFolders: flag(false),
  /** Title, channel, description and chapters inside the file. */
  embedMetadata: flag(true),
  embedThumbnail: flag(false),
  extraArgs: text('', (v) => extraArgsProblem(v) === null),
  /** Opening a video also downloads it. */
  downloadOnOpen: flag(false),

  // Network
  parallelDownloads: number(2, 1, 5),
  /** Megabytes per second for each download. 0: no limit. */
  speedLimit: number(0, 0, 10_000),
  retries: number(10, 0, 100),
  cookiesFrom: choice(COOKIE_BROWSERS, 'off'),

  // Subscriptions
  /** Minutes between checks for new videos. 0: only when asked. */
  checkEvery: number(60, 0, 1440),
  /** Automatic downloads stop when less than this is free. */
  keepFreeGb: number(10, 0, 100_000),
  feedSize: choice(FEED_SIZES, 60),
  /** Show the subscribed channels as tiles with their pictures, which are fetched from YouTube. */
  channelPictures: flag(false),
  /** Download this many of the newest videos of the whole feed, without Shorts. 0: off. */
  feedDownloads: choice(FEED_DOWNLOADS, 0),
  /** Delete such a download once newer videos have pushed it out of that number, watched or not. */
  feedDelete: flag(false),

  // Library
  /** Delete videos this many days after they were watched. 0: never. */
  deleteWatchedDays: choice(DELETE_DAYS, 0),
  /** When that was switched on. Set by itself. */
  deleteWatchedSince: number(0, 0, Number.MAX_SAFE_INTEGER),
  /** Delete automatic downloads that were not watched within this many days. 0: never. */
  deleteUnwatchedDays: choice(DELETE_DAYS, 0),
  /** When that was switched on. Set by itself. */
  deleteUnwatchedSince: number(0, 0, Number.MAX_SAFE_INTEGER),

  // Player
  /** Remember the playback speed for each channel, instead of one for all. */
  speedPerChannel: flag(false),

  videoSize: choice(VIDEO_SIZES, 220),

  /** Keep running when the last window is closed, with an icon next to the clock. */
  background: flag(false),

  // Notifications
  notifyFinished: flag(true),
  notifyNew: flag(true),

  // Privacy
  connection: choice(CONNECTIONS, 'direct'),
  torAddress: text('127.0.0.1:9050', (v) => parseHostPort(v) !== null),
  vpnInterface: text('', (v) => /^[\w.@:-]{0,15}$/.test(v)),
  proxyUrl: text('', (v) => v === '' || parseProxyUrl(v) !== null),
  blockIfDown: flag(true),

  // Appearance
  theme: choice(THEMES, 'dark')
}

export type Settings = { [K in keyof typeof definitions]: (typeof definitions)[K]['default'] }

const DOWNLOAD_KEYS = [
  'folder', 'quality', 'videoFormat', 'audioFormat', 'prefer60fps', 'subtitles', 'autoCaptions',
  'fileName', 'channelFolders', 'embedMetadata', 'embedThumbnail'
] as const
/** The settings that can differ per download. */
export type DownloadOptions = Pick<Settings, (typeof DOWNLOAD_KEYS)[number]>

export const defaultSettings = (folder: string): Settings => ({
  ...(Object.fromEntries(Object.entries(definitions).map(([key, d]) => [key, d.default])) as Settings),
  folder
})

/** Keeps only known settings with valid values. */
export function cleanSettings(input: unknown): Partial<Settings> {
  return Object.fromEntries(
    Object.entries(input ?? {}).filter(
      ([key, value]) => Object.hasOwn(definitions, key) && definitions[key as keyof Settings].valid(value)
    )
  )
}

/** What a channel can have its own choice of. Null: the normal setting. */
export interface OwnQuality {
  quality: Quality | null
  videoFormat: VideoFormat | null
}

/** The options for a download, with the channel's own quality if it has one. */
export const downloadOptions = (settings: DownloadOptions, channel?: OwnQuality | null): DownloadOptions => ({
  ...(Object.fromEntries(DOWNLOAD_KEYS.map((key) => [key, settings[key]])) as unknown as DownloadOptions),
  ...(channel?.quality && { quality: channel.quality }),
  ...(channel?.videoFormat && { videoFormat: channel.videoFormat })
})
