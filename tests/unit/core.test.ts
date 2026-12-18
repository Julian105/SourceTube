import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { checkFolder } from '../../src/main/folder'
import { parseRange, serveFile } from '../../src/main/media'
import { commentArgs, downloadArgs, expectedBytes, formatArgs, networkArgs, parseComments, parseDetails, parseProgress, readableError } from '../../src/main/ytdlpFormat'
import { cleanSettings, defaultSettings, type DownloadOptions } from '../../src/shared/settings'
import { videoIdFromUrl } from '../../src/shared/videoId'

const options: DownloadOptions = {
  folder: '/v', quality: '720', videoFormat: 'compatible', audioFormat: 'm4a', prefer60fps: false
}
const dir = mkdtempSync(join(tmpdir(), 'sourcetube-test-'))
afterAll(() => rmSync(dir, { recursive: true }))

describe('video links', () => {
  it.each([
    ['https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=10', 'aqz-KE-bpKQ'],
    ['youtu.be/aqz-KE-bpKQ?si=x', 'aqz-KE-bpKQ'],
    ['https://m.youtube.com/shorts/aqz-KE-bpKQ', 'aqz-KE-bpKQ'],
    ['https://youtube.com/@Blender', null],
    ['https://notyoutube.com/watch?v=aqz-KE-bpKQ', null],
    ['skateboarding', null]
  ])('%s', (text, id) => expect(videoIdFromUrl(text)).toBe(id))
})

describe('yt-dlp', () => {
  it('asks for small H.264 MP4 at 720p by default', () => {
    const args = formatArgs(options)
    expect(args[args.indexOf('-S') + 1]).toBe('lang,res:720,fps:30,vcodec:h264,channels:2,acodec:aac,proto')
    expect(args.at(-1)).toBe('mp4/mkv')
  })
  it('always delivers MKV when asked', () => {
    expect(formatArgs({ ...options, videoFormat: 'mkv' }).slice(-2)).toEqual(['--remux-video', 'mkv'])
  })
  it('extracts audio only when asked', () => {
    expect(formatArgs({ ...options, quality: 'audio', audioFormat: 'mp3' }).slice(-3)).toEqual(['-x', '--audio-format', 'mp3'])
  })
  it('keeps the ID from being read as an option', () => {
    expect(downloadArgs('-abcdefghij', options).slice(-2)).toEqual(['--', 'https://www.youtube.com/watch?v=-abcdefghij'])
  })
  it('parses progress, including unknown values', () => {
    expect(parseProgress('ST-PROGRESS|downloading|1024|NA|4096.5|NA|3')).toEqual({
      finished: false, downloaded: 1024, total: 4096.5, speed: null, eta: 3
    })
    expect(parseProgress('something else')).toBeNull()
  })
  it('asks for replies only when wanted', () => {
    expect(commentArgs('aqz-KE-bpKQ', 'top', 20, false)).toContain('youtube:max_comments=20,20,0,0;comment_sort=top')
    expect(commentArgs('aqz-KE-bpKQ', 'new', 20, true)).toContain('youtube:max_comments=120,20,100,5;comment_sort=new')
  })
  it('reads comments, and copes with none', () => {
    expect(parseComments({ comments: null })).toEqual([])
    expect(parseComments({ comments: [{ id: 'a', parent: 'root', author: '@x', text: 'hi', like_count: 2 }, { id: 'a.b', parent: 'a' }] }))
      .toMatchObject([{ id: 'a', parent: null, likes: 2, pinned: false }, { id: 'a.b', parent: 'a', author: 'Unknown', likes: 0 }])
  })
  it('passes network settings on', () => {
    const settings = defaultSettings('/v')
    expect(networkArgs(settings)).not.toContain('--limit-rate')
    expect(networkArgs({ ...settings, speedLimit: 1.5, cookiesFrom: 'firefox' })).toEqual(
      expect.arrayContaining(['--limit-rate', '1.5M', '--cookies-from-browser', 'firefox'])
    )
  })
  it('adds up the video and audio sizes', () => {
    expect(expectedBytes({ requested_formats: [{ filesize: 10 }, { filesize_approx: 5 }] })).toBe(15)
    expect(expectedBytes({ requested_formats: [{ filesize: 10 }, {}] })).toBeNull()
  })
  it('copes with missing details', () => {
    expect(parseDetails({ id: 'aqz-KE-bpKQ', upload_date: '20141110' })).toMatchObject({
      title: 'Untitled video', duration: null, uploadDate: '2014-11-10', live: false
    })
  })
  it('makes errors readable', () => {
    expect(readableError('ERROR: [youtube] aqz-KE-bpKQ: Private video. Sign in')).toBe('Private video. Sign in')
    expect(readableError('ERROR: [youtube] aqz-KE-bpKQ: Sign in to confirm you’re not a bot')).toMatch(/bot check/)
  })
})

describe('serving files', () => {
  it.each([
    [null, null],
    ['bytes=0-', { start: 0, end: 9 }],
    ['bytes=2-4', { start: 2, end: 4 }],
    ['bytes=5-99', { start: 5, end: 9 }],
    ['bytes=-3', { start: 7, end: 9 }],
    ['bytes=10-', 'invalid']
  ])('range %s', (header, expected) => expect(parseRange(header, 10)).toEqual(expected))

  it('sends just the requested part', async () => {
    const file = join(dir, 'a.mp4')
    writeFileSync(file, '0123456789')
    const response = await serveFile(file, 'bytes=2-4')
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Range')).toBe('bytes 2-4/10')
    expect(await response.text()).toBe('234')
    expect((await serveFile(join(dir, 'gone.mp4'), null)).status).toBe(404)
  })
})

describe('settings and folder', () => {
  it('drops unknown or invalid settings', () => {
    expect(cleanSettings({ torAddress: 'nonsense', proxyUrl: 'ftp://x', parallelDownloads: 99, toString: 1 })).toEqual({})
    expect(cleanSettings({ proxyUrl: 'socks5://u:p@host:1080' })).toHaveProperty('proxyUrl')
    expect(cleanSettings({ quality: '720', videoFormat: 'exe', folder: 'relative', extra: 1 })).toEqual({ quality: '720' })
  })
  it('accepts a folder that can be created and rejects files and locked places', async () => {
    expect((await checkFolder(join(dir, 'new/deeper'))).ok).toBe(true)
    writeFileSync(join(dir, 'file'), '')
    expect((await checkFolder(join(dir, 'file'))).ok).toBe(false)
    expect((await checkFolder('/proc/nope')).ok).toBe(false)
  })
})
