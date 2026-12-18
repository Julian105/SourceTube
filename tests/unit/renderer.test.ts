import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ago, bytes, count, duration, status, views } from '../../src/renderer/src/format'
import { back, go, nav, openChannel } from '../../src/renderer/src/store/navigation'
import { loadMore, runSearch, search } from '../../src/renderer/src/store/search'
import { errorText } from '../../src/renderer/src/store/state'
import type { DownloadState, VideoSummary } from '../../src/shared/types'

const video = (id: string): VideoSummary => ({ id, title: id, channel: '', duration: 1, viewCount: 1, thumbnail: '', live: false })

describe('formatting', () => {
  it('shows lengths', () => {
    expect([0, 59.6, 61, 3599.7, 3661, null].map(duration)).toEqual(['0:00', '1:00', '1:01', '1:00:00', '1:01:01', ''])
  })
  it('shows sizes', () => {
    expect([0, 999, 1000, 1_500_000, 999_999, 999_999_999, 99_960_000, 12_345_678_901].map(bytes))
      .toEqual(['0 B', '999 B', '1 KB', '1.5 MB', '1.0 MB', '1.0 GB', '100 MB', '12.3 GB'])
  })
  it('shows views, counts and ages', () => {
    expect([views(1), views(1500), views(null), count(1, 'video'), count(0, 'video')]).toEqual(['1 view', '1.5K views', '', '1 video', '0 videos'])
    const minutes = (n: number): string => ago(Date.now() - n * 60_000)
    expect([-5, 0, 1, 90, 60 * 24 * 8].map(minutes)).toEqual(['just now', 'just now', '1 minute ago', '1 hour ago', '1 week ago'])
  })
  it('describes downloads', () => {
    const item = { status: 'downloading', progress: 0.999, downloadedBytes: 999, totalBytes: 1000, speed: null, eta: 0 } as DownloadState
    expect(status(item, false)).toBe('99% · 999 B of 1 KB · 0:00 left')
    expect(status({ ...item, status: 'queued' }, true)).toBe('Waiting for the connection')
    expect(status({ ...item, status: 'error', error: null }, false)).toBe('Download failed')
  })
  it('removes the technical part of errors', () => {
    expect(errorText(new Error("Error invoking remote method 'search': YtdlpError: Private video"))).toBe('Private video')
    expect(errorText(new Error("Error invoking remote method 'search': Error: Error 5"))).toBe('Error 5')
  })
})

describe('navigation', () => {
  beforeEach(() => Object.assign(nav, { page: { name: 'library' }, history: [] }))
  it('goes back step by step, and ignores going where you are', () => {
    openChannel('@x', 'X')
    openChannel('@x', 'X')
    go({ name: 'downloads' })
    back()
    expect(nav.page).toEqual({ name: 'channel', ref: '@x', title: 'X' })
    back()
    back()
    expect(nav.page).toEqual({ name: 'library' })
  })
})

describe('search', () => {
  let answers: { query: string; page: number; resolve(found: VideoSummary[]): void; reject(error: Error): void }[]
  beforeEach(() => {
    answers = []
    Object.assign(nav, { page: { name: 'search' }, history: [] })
    Object.assign(search, { query: '', results: [], page: 0, loading: false, more: false, error: '' })
    vi.stubGlobal('window', { api: { search: (query: string, page: number) =>
      new Promise((resolve, reject) => answers.push({ query, page, resolve, reject })) } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows only the newest search, even if an older one answers later', async () => {
    const first = runSearch('one')
    const second = runSearch('two')
    answers[1]!.resolve([video('2')])
    answers[0]!.resolve([video('1')])
    await Promise.all([first, second])
    expect(search).toMatchObject({ query: 'two', page: 1, loading: false, more: true })
    expect(search.results.map((v) => v.id)).toEqual(['2'])
  })
  it('leaves out repeats, and can continue after an error', async () => {
    const first = runSearch('one')
    answers[0]!.resolve([video('1'), video('2')])
    await first
    const failing = loadMore()
    answers[1]!.reject(new Error('no'))
    await failing
    expect(search).toMatchObject({ error: 'no', page: 1, loading: false })
    const again = loadMore()
    expect(answers[2]).toMatchObject({ page: 2 })
    answers[2]!.resolve([video('2'), video('3')])
    await again
    expect(search.results.map((v) => v.id)).toEqual(['1', '2', '3'])
  })
  it('opens links instead of searching for them', async () => {
    await runSearch(' https://youtu.be/aqz-KE-bpKQ ')
    expect(nav.page).toMatchObject({ name: 'video', video: { id: 'aqz-KE-bpKQ' } })
    await runSearch('youtube.com/@Blender')
    expect(nav.page).toMatchObject({ name: 'channel', ref: '@Blender' })
    await runSearch('   ')
    expect(answers).toEqual([])
  })
})
