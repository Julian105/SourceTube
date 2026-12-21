import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listedDate } from '../../src/main/ytdlpFormat'
import { ago } from '../../src/renderer/src/format'

const MINUTE = 60
const HOUR = 3600
const DAY = 86_400

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** What yt-dlp makes of "3 weeks ago": it goes back that far and rounds to the nearest day, hour or minute. */
function ytdlpTime(amount: number, unit: string): number {
  const now = Date.now() / 1000
  const round = (time: number, to: number): number => Math.floor((time + to / 2) / to) * to
  if (unit === 'minute') return round(now - amount * MINUTE, MINUTE)
  if (unit === 'hour') return round(now - amount * HOUR, HOUR)
  if (unit === 'day' || unit === 'week') return round(now - amount * (unit === 'week' ? 7 : 1) * DAY, DAY)
  const date = new Date(Date.now())
  const day = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() - amount * (unit === 'year' ? 12 : 1))
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(day, last))
  return round(date.getTime() / 1000, DAY)
}
const shown = (amount: number, unit: string): string => ago(listedDate(ytdlpTime(amount, unit))!)
const said = (amount: number, unit: string): string => `${amount} ${unit}${amount === 1 ? '' : 's'} ago`

describe('dates in lists', () => {
  it('say the same as YouTube, on every day of the year and at any time of day', () => {
    const cases: [number, string][] = [
      [1, 'minute'], [59, 'minute'], [1, 'hour'], [11, 'hour'], [1, 'day'], [6, 'day'], [1, 'week'], [3, 'week'],
      [2, 'month'], [3, 'month'], [6, 'month'], [11, 'month'], [1, 'year'], [2, 'year'], [10, 'year']
    ]
    const wrong = new Set<string>()
    // Two years, one of them with a 29 February.
    for (let day = 0; day < 2 * 366; day++) {
      for (const hour of [0.2, 11.9, 12.1, 23.8]) {
        vi.setSystemTime(Date.UTC(2027, 0, 1 + day) + hour * HOUR * 1000)
        for (const [amount, unit] of cases) {
          if (shown(amount, unit) !== said(amount, unit)) wrong.add(`${said(amount, unit)} → ${shown(amount, unit)}`)
        }
      }
    }
    expect([...wrong]).toEqual([])
  })
  it('call the month after a short February four weeks', () => {
    vi.setSystemTime(Date.UTC(2026, 2, 10, 18))
    expect(shown(1, 'month')).toBe('4 weeks ago')
  })
  it('are left out when unknown or still to come', () => {
    vi.setSystemTime(Date.UTC(2026, 5, 1))
    for (const value of [undefined, null, 'x', 0, Date.UTC(2026, 5, 3) / 1000]) expect(listedDate(value)).toBeUndefined()
  })
})
