import type { DownloadState } from '../../shared/types'

export function duration(seconds: number | null): string {
  if (seconds === null) return ''
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

export const compact = (value: number): string =>
  new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)

export const views = (count: number | null): string =>
  count === null
    ? ''
    : `${compact(count)} ${count === 1 ? 'view' : 'views'}`

export function bytes(value: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let unit = 0
  while (value >= 999.5 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  return `${value.toFixed(unit < 2 || value >= 99.95 ? 0 : 1)} ${units[unit]}`
}

export function status(item: DownloadState, blocked: boolean): string {
  if (item.status === 'queued') return blocked ? 'Waiting for the connection' : 'Waiting for another download'
  if (item.status === 'paused') return 'Paused'
  if (item.status === 'processing') return 'Finishing the file'
  if (item.status === 'error') return item.error ?? 'Download failed'
  if (item.progress === null) return 'Starting download'
  const parts = [`${Math.floor(item.progress * 100)}%`]
  parts.push(item.totalBytes ? `${bytes(item.downloadedBytes)} of ${bytes(item.totalBytes)}` : bytes(item.downloadedBytes))
  if (item.speed) parts.push(`${bytes(item.speed)}/s`)
  if (item.eta !== null) parts.push(`${duration(item.eta)} left`)
  return parts.join(' · ')
}

export const count = (n: number, noun: string, plural = `${noun}s`): string => `${n} ${n === 1 ? noun : plural}`

/** "20:45" */
export const clock = (time: number): string =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000], ['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3600], ['minute', 60]
]

/** "3 days ago" */
export function ago(time: number): string {
  const seconds = (Date.now() - time) / 1000
  const unit = UNITS.find(([, size]) => seconds >= size)
  return unit ? new Intl.RelativeTimeFormat('en').format(-Math.floor(seconds / unit[1]), unit[0]) : 'just now'
}
