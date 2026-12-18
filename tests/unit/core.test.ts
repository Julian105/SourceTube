import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { cleanEnvironment } from '../../src/main/environment'
import { checkFolder } from '../../src/main/folder'
import { checkTools } from '../../src/main/tools'
import { parseRange, serveFile } from '../../src/main/media'
import { commentArgs, downloadArgs, embedArgs, expectedBytes, formatArgs, nameArgs, networkArgs, parseComments, parseDetails, parseProgress, readableError } from '../../src/main/ytdlpFormat'
import { extraArgsProblem, splitArgs } from '../../src/shared/extraArgs'
import { parseVtt } from '../../src/main/subtitles'
import { cleanSettings, defaultSettings, FILE_NAMES, parseLanguages, parseProxyUrl, type DownloadOptions } from '../../src/shared/settings'
import { videoIdFromUrl } from '../../src/shared/videoId'

const options: DownloadOptions = {
  folder: '/v', quality: '720', videoFormat: 'compatible', audioFormat: 'm4a', prefer60fps: false,
  subtitles: '', autoCaptions: false, fileName: 'title', channelFolders: false, embedMetadata: true, embedThumbnail: false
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
  it('puts into the file what was asked for, and only where it fits', () => {
    expect(embedArgs(options)).toEqual(['--embed-metadata'])
    const all = { ...options, embedThumbnail: true, subtitles: 'en, pt-BR', autoCaptions: true }
    expect(embedArgs(all)).toEqual(expect.arrayContaining(['--embed-thumbnail', '--write-auto-subs', 'en(-[A-Z]{2})?,pt-BR']))
    expect(embedArgs({ ...all, videoFormat: 'webm' })).not.toContain('--embed-thumbnail')
    expect(embedArgs({ ...all, quality: 'audio' })).toEqual(['--embed-metadata'])
    expect(embedArgs({ ...all, quality: 'audio', audioFormat: 'mp3' })).toEqual(['--embed-metadata', '--embed-thumbnail', '--convert-thumbnails', 'jpg'])
  })
  it('always keeps the ID in the file name', () => {
    for (const fileName of FILE_NAMES) expect(nameArgs({ ...options, fileName }).at(-1)).toMatch(/ \[%\(id\)s\]\.%\(ext\)s$/)
    expect(nameArgs({ ...options, channelFolders: true }).at(-1)).toMatch(/^[^/]+\/[^/]+$/)
  })
  it.skipIf(checkTools().missing.includes('yt-dlp'))('gets visible files inside the folder from yt-dlp, whatever the title', () => {
    const name = (title: string, channel: string): string => {
      const info = join(dir, 'info.json')
      const details = { id: 'jNQXAC9IVRw', title, channel, ext: 'mp4', upload_date: '20050424', url: 'https://x.invalid/', extractor: 'youtube', extractor_key: 'Youtube', webpage_url: 'x' }
      writeFileSync(info, JSON.stringify(details))
      const args = nameArgs({ ...options, fileName: 'channel-title', channelFolders: true })
      return execFileSync('yt-dlp', ['--ignore-config', '--load-info-json', info, '--skip-download', '--print', 'filename', ...args], { encoding: 'utf8' }).trim()
    }
    expect(name('...and then', '.dot')).toBe('dot/dot - and then [jNQXAC9IVRw].mp4')
    expect(name('..', '..')).toBe('Unknown channel/Unknown channel - Untitled [jNQXAC9IVRw].mp4')
    expect(name('a/b', 'c/..')).toBe('c⧸../c⧸.. - a⧸b [jNQXAC9IVRw].mp4')
  }, 20_000)
  it('puts extra arguments where they cannot change the file name', () => {
    const args = downloadArgs('aqz-KE-bpKQ', options, ['--embed-info-json'])
    expect(args.indexOf('--embed-info-json')).toBeLessThan(args.indexOf('-o'))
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
    expect(readableError('ERROR: HTTP Error 429: Too Many Requests')).toMatch(/limiting/)
    expect(readableError('ERROR: Cannot open "Route 429.mp4"')).toMatch(/Route 429/)
    expect(readableError('Usage: x\n\nyt-dlp: error: no such option: --x\nType yt-dlp --help to see a list of all options.\n')).toBe('no such option: --x')
    expect(readableError('ERROR: [youtube] aqz-KE-bpKQ: Private video. Sign in')).toBe('Private video. Sign in')
    expect(readableError('ERROR: [youtube] aqz-KE-bpKQ: Sign in to confirm you’re not a bot')).toMatch(/bot check/)
  })
})

describe('extra arguments', () => {
  it('splits like a shell', () => {
    expect(splitArgs('--a b\\')).toBeNull()
    expect(splitArgs(`--a "b c" 'd "e' f\\ g ""`)).toEqual(['--a', 'b c', 'd "e', 'f g', ''])
    expect(splitArgs('--a "b')).toBeNull()
    expect(splitArgs('  ')).toEqual([])
  })
  it.each(['', '--sleep-interval 5', '-N 4 --no-part', '--embed-info-json', '-S "res:480"', '--postprocessor-args "ffmpeg:-threads 2"'])(
    'accepts %s', (line) => expect(extraArgsProblem(line)).toBeNull())
  it.each([
    '--proxy ""', '--prox=x', '--PROXY x', '--exec ls', '--downloader aria2c', '-o x', '-ko x', '-P /tmp', '--config-loc x',
    '--sponsorblock-remove all', '-- https://x', 'https://youtu.be/x', '--a "b'
  ])('refuses %s', (line) => expect(extraArgsProblem(line)).toBeTruthy())
})

describe('subtitles', () => {
  it('reads what ffmpeg writes', () => {
    expect(parseVtt('WEBVTT\n\n01:47.250 --> 01:50.500\nOne\ntwo\n\n1:00:00.000 --> 1:00:01.000 line:1\n<i>x</i>\n')).toEqual([
      { start: 107.25, end: 110.5, text: 'One\ntwo' }, { start: 3600, end: 3601, text: '<i>x</i>' }
    ])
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

describe('programs on the system', () => {
  it('removes what an AppImage adds to the environment', () => {
    const env: Record<string, string | undefined> = {
      APPDIR: '/tmp/.mount_x', PATH: '/tmp/.mount_x:/tmp/.mount_x/usr/sbin:/usr/bin', LD_LIBRARY_PATH: '/tmp/.mount_x/usr/lib',
      XDG_DATA_DIRS: '/tmp/.mount_x/usr/share/:/usr/share', HOME: '/home/u'
    }
    cleanEnvironment(env, '/home/u')
    expect(env).toEqual({ APPDIR: '/tmp/.mount_x', PATH: '/usr/bin:/home/u/.local/bin', XDG_DATA_DIRS: '/usr/share', HOME: '/home/u' })
  })
  it('names what is missing', () => {
    const bin = join(dir, 'bin')
    mkdirSync(bin)
    expect(checkTools(bin)).toEqual({ missing: ['yt-dlp', 'ffmpeg'], recommended: ['deno'], install: null })
    for (const name of ['yt-dlp', 'ffmpeg', 'apt']) writeFileSync(join(bin, name), '', { mode: 0o755 })
    expect(checkTools(`/nope:${bin}`)).toMatchObject({ missing: ['ffprobe'], install: 'sudo apt install yt-dlp ffmpeg' })
  })
})

describe('settings and folder', () => {
  it('accepts language codes in any case, the way YouTube writes them', () => {
    expect(parseLanguages('EN, pt-br zh-hans')).toEqual(['en', 'pt-BR', 'zh-Hans'])
    expect(parseLanguages('')).toEqual([])
    expect(parseLanguages('en;de')).toBeNull()
  })
  it('refuses proxy logins that cannot be sent', () => {
    expect(parseProxyUrl('socks5://u%40x:p@host:1080')).not.toBeNull()
    expect(parseProxyUrl('socks5://u:50%off@host:1080')).toBeNull()
    expect(parseProxyUrl(`socks5://${'u'.repeat(256)}:p@host:1080`)).toBeNull()
  })
  it('drops unknown or invalid settings', () => {
    expect(cleanSettings({ torAddress: 'nonsense', proxyUrl: 'ftp://x', parallelDownloads: 99, toString: 1 })).toEqual({})
    expect(cleanSettings({ proxyUrl: 'socks5://u:p@host:1080' })).toHaveProperty('proxyUrl')
    expect(cleanSettings({ quality: '720', videoFormat: 'exe', folder: 'relative', extra: 1 })).toEqual({ quality: '720' })
    expect(cleanSettings({ subtitles: 'en, de' })).toEqual({ subtitles: 'en, de' })
    expect(cleanSettings({ subtitles: 'en;all', extraArgs: '--exec x', fileName: '../x' })).toEqual({})
  })
  it('accepts a folder that can be created and rejects files and locked places', async () => {
    expect((await checkFolder(join(dir, 'new/deeper'))).ok).toBe(true)
    writeFileSync(join(dir, 'file'), '')
    expect((await checkFolder(join(dir, 'file'))).ok).toBe(false)
    expect((await checkFolder('/proc/nope')).ok).toBe(false)
  })
})
