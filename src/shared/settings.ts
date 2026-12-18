/**
 * Every setting is defined here, once: its default and which values are allowed.
 * To add one, add a line below and a field in the settings screen.
 */
export const QUALITIES = ['best', '2160', '1440', '1080', '720', '480', 'audio'] as const
export const VIDEO_FORMATS = ['compatible', 'smallest', 'webm', 'mkv'] as const
export const AUDIO_FORMATS = ['m4a', 'mp3', 'opus'] as const
export const THEMES = ['dark', 'light'] as const
export const CONNECTIONS = ['direct', 'tor', 'vpn', 'proxy'] as const
export const COOKIE_BROWSERS = ['off', 'firefox', 'chromium', 'chrome', 'brave', 'edge', 'opera', 'vivaldi'] as const

export type Quality = (typeof QUALITIES)[number]
export type VideoFormat = (typeof VIDEO_FORMATS)[number]
export type AudioFormat = (typeof AUDIO_FORMATS)[number]
export type ConnectionMode = (typeof CONNECTIONS)[number]

interface Definition<T> {
  default: T
  valid: (value: unknown) => boolean
}

const choice = <T extends string>(values: readonly T[], fallback: NoInfer<T>): Definition<T> => ({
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
    return url.hostname && (url.port || url.protocol === 'http:') ? url : null
  } catch {
    return null
  }
}

const definitions = {
  // Downloads. The folder default is set at startup, because it depends on the user.
  folder: text('', (v) => v.startsWith('/')),
  quality: choice(QUALITIES, '720'),
  videoFormat: choice(VIDEO_FORMATS, 'compatible'),
  audioFormat: choice(AUDIO_FORMATS, 'm4a'),
  /** Off by default: 30 fps files are much smaller. */
  prefer60fps: flag(false),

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
  feedShorts: flag(true),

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

const DOWNLOAD_KEYS = ['folder', 'quality', 'videoFormat', 'audioFormat', 'prefer60fps'] as const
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

export const downloadOptions = (settings: DownloadOptions): DownloadOptions =>
  Object.fromEntries(DOWNLOAD_KEYS.map((key) => [key, settings[key]])) as unknown as DownloadOptions
