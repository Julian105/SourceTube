import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readChapters } from '../../src/main/chapters'
import { startJob } from '../../src/main/downloadJob'
import type { Connection } from '../../src/main/network/connection'
import { readSubtitles } from '../../src/main/subtitles'
import { checkTools } from '../../src/main/tools'
import { Ytdlp } from '../../src/main/ytdlp'
import { defaultSettings, downloadOptions, type Settings } from '../../src/shared/settings'

const ID = 'jNQXAC9IVRw'
const root = mkdtempSync(join(tmpdir(), 'sourcetube-ytdlp-'))
afterAll(() => rmSync(root, { recursive: true }))

let dir: string
let n = 0
let settings: Settings
let blocked: boolean
let mode: string
let ytdlp: Ytdlp

/** Puts a small shell script in place of yt-dlp. It notes its arguments, one line per start. */
function fake(script: string): void {
  writeFileSync(join(dir, 'bin', 'yt-dlp'), `#!/bin/bash\nprintf '%s\\x1f' "$@" >> "${dir}/calls"; echo >> "${dir}/calls"\n${script}\n`, { mode: 0o755 })
}
const calls = (): string[][] =>
  existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').map((line) => line.split('\x1f').slice(0, -1)) : []

beforeEach(() => {
  dir = join(root, String(++n))
  mkdirSync(join(dir, 'bin'), { recursive: true })
  vi.stubEnv('PATH', `${join(dir, 'bin')}:${process.env.PATH}`)
  settings = defaultSettings(join(dir, 'videos'))
  blocked = false
  mode = 'direct'
  const connection = {
    assertUsable: () => { if (blocked) throw new Error('The connection is down.') },
    proxyUrl: (key: string) => `http://${key}:x@127.0.0.1:1`,
    status: () => ({ mode })
  } as unknown as Connection
  ytdlp = new Ytdlp(connection, () => settings)
})
afterEach(() => {
  ytdlp.killAll()
  vi.unstubAllEnvs()
})

describe('running yt-dlp', () => {
  const entry = (id: string): string => JSON.stringify({ entries: [{ id, title: 'T', channel: 'C', duration: 5 }, null] })

  it('always goes through the gateway and ignores the user\'s own configuration', async () => {
    fake(`echo '${entry(ID)}'`)
    expect(await ytdlp.search('-odd "query"', 2)).toMatchObject([{ id: ID, title: 'T' }])
    const [args] = calls()
    expect(args).toContain('--ignore-config')
    expect(args![args!.indexOf('--proxy') + 1]).toMatch(/^http:\/\/\w{16}:x@127\.0\.0\.1:1$/)
    expect(args!.slice(-2)).toEqual(['--', 'ytsearch40:-odd "query"'])
    expect(args![args!.indexOf('-I') + 1]).toBe('21:40')
  })
  it('says roughly when videos in lists were uploaded', async () => {
    const day = Date.UTC(2024, 0, 5) / 1000
    fake(`echo '{"channel_id":"UC","entries":[{"id":"${ID}","timestamp":${day}},{"id":"b"},{"id":"c","timestamp":${day},"live_status":"is_live"}]}'`)
    const lists = [await ytdlp.search('x', 1), (await ytdlp.channel('@x', 'videos', 1)).videos, (await ytdlp.playlist('PL1', 1)).videos]
    for (const list of lists) {
      expect(list.map((video) => video.published)).toEqual([(day - 1.5 * 86_400) * 1000, undefined, undefined])
    }
    expect(calls()).toHaveLength(3)
    for (const args of calls()) expect(args[args.indexOf('--extractor-args') + 1]).toBe('youtubetab:approximate_date')
  })
  it('does not even start while the connection is blocked', async () => {
    fake('echo {}')
    blocked = true
    await expect(ytdlp.details(ID)).rejects.toThrow('The connection is down.')
    expect(calls()).toEqual([])
  })
  it('remembers answers, but not errors', async () => {
    fake('echo "ERROR: [youtube] x: Private video" >&2; exit 1')
    await expect(ytdlp.details(ID)).rejects.toThrow('Private video')
    fake(`echo '{"id":"${ID}","title":"Zoo"}'`)
    const [a, b] = await Promise.all([ytdlp.details(ID), ytdlp.details(ID)])
    expect([a.title, b.title]).toEqual(['Zoo', 'Zoo'])
    expect(calls()).toHaveLength(2)
  })
  it('tries other Tor addresses after a bot check, but only in Tor mode', async () => {
    fake(`if [ $(wc -l < "${dir}/calls") -lt 3 ]; then echo "ERROR: Sign in to confirm you are not a bot" >&2; exit 1; fi; echo '${entry(ID)}'`)
    mode = 'tor'
    expect(await ytdlp.search('x', 1)).toHaveLength(1)
    const keys = calls().map((args) => args[args.indexOf('--proxy') + 1])
    expect(new Set(keys).size).toBe(3)
    fake('echo "ERROR: Sign in to confirm you are not a bot" >&2; exit 1')
    await expect(ytdlp.search('y', 1)).rejects.toThrow(/refused 5 different Tor addresses/)
    expect(calls()).toHaveLength(8)
    mode = 'direct'
    await expect(ytdlp.search('z', 1)).rejects.toThrow(/bot check/)
    expect(calls()).toHaveLength(9)
  })
  it('does not try again after being stopped', async () => {
    mode = 'tor'
    fake(`trap 'echo "ERROR: Sign in to confirm you are not a bot" >&2; exit 1' TERM; touch "${dir}/ready"; while true; do sleep 0.05; done`)
    const running = ytdlp.run([], () => {})
    const ended = running.done.catch((error: Error) => error.message)
    await vi.waitUntil(() => existsSync(join(dir, 'ready')))
    running.kill()
    expect(await ended).toMatch(/bot check/)
    expect(calls()).toHaveLength(1)
  })
  it('treats a missing channel tab as empty, and other errors as errors', async () => {
    fake('echo "ERROR: [youtube:tab] @x: This channel does not have a shorts tab" >&2; exit 1')
    expect(await ytdlp.channel('@x', 'shorts', 1)).toMatchObject({ videos: [], more: false })
    fake('echo "ERROR: [youtube:tab] @x: HTTP Error 404: Not Found" >&2; exit 1')
    await expect(ytdlp.channel('@x', 'videos', 1)).rejects.toThrow(/404/)
  })
  it('finds channels, and leaves out whatever else is in the results', async () => {
    const id = `UC${'a'.repeat(22)}`
    fake(`echo '${JSON.stringify({ entries: [{ id, title: 'N' }, { id: ID, title: 'a video' }, null] })}'`)
    expect((await ytdlp.searchChannels('a&b c', 2)).map((channel) => channel.id)).toEqual([id])
    expect(calls()[0]!.at(-1)).toBe('https://www.youtube.com/results?search_query=a%26b%20c&sp=EgIQAg%253D%253D')
  })
  it('reads a playlist page by page, without videos that cannot be seen', async () => {
    const entries = [{ id: ID, title: 'One', duration: 5 }, { id: 'aaaaaaaaaa0', title: '[Private video]', duration: null }, { id: 'aaaaaaaaaa4', title: '[Deleted video]' }]
    fake(`echo '${JSON.stringify({ title: 'Series', channel: 'C', channel_id: 'UC1', playlist_count: 250, entries })}'`)
    expect(await ytdlp.playlist('PL123', 2)).toMatchObject({ title: 'Series', channel: 'C', channelId: 'UC1', total: 250, videos: [{ id: ID }], more: true })
    expect((await ytdlp.playlist('PL123', 3)).more).toBe(false)
    expect(calls()[0]!.slice(-4)).toEqual(['-I', '101:200', '--', 'https://www.youtube.com/playlist?list=PL123'])
  })
  it('finds the newest uploads of a channel in its own playlist', async () => {
    fake(`echo '${JSON.stringify({ entries: [{ id: ID, title: 'One', duration: 5 }] })}'`)
    expect(await ytdlp.uploads('UCUCabc')).toMatchObject([{ id: ID, duration: 5 }])
    expect(calls()[0]!.at(-1)).toBe('https://www.youtube.com/playlist?list=UUUCabc')
  })
  it('says so when yt-dlp is not installed', async () => {
    vi.stubEnv('PATH', join(dir, 'nothing'))
    await expect(ytdlp.version()).rejects.toThrow('yt-dlp is not installed.')
  })
  it('lets yt-dlp judge extra options, without a download', async () => {
    fake('printf "Usage: x\\n\\nyt-dlp: error: You must provide at least one URL.\\nType yt-dlp --help\\n" >&2; exit 2')
    expect(await ytdlp.checkExtraArgs('--sleep-interval 5')).toBeNull()
    expect(calls()[0]!.slice(-2)).toEqual(['--sleep-interval', '5'])
    fake('echo "yt-dlp: error: no such option: --nope" >&2; exit 2')
    expect(await ytdlp.checkExtraArgs('--nope')).toMatch(/no such option: --nope/)
    const before = calls().length
    expect(await ytdlp.checkExtraArgs('--exec ls')).toMatch(/cannot be used/)
    expect(await ytdlp.checkExtraArgs('  ')).toBeNull()
    expect(calls()).toHaveLength(before)
  })
  it('stops everything it started, including what yt-dlp itself started', async () => {
    fake(`sleep 30 & echo $! > "${dir}/child"; wait`)
    const running = ytdlp.run([], () => {})
    const ended = running.done.catch(() => 'ended')
    await vi.waitUntil(() => existsSync(join(dir, 'child')) && readFileSync(join(dir, 'child'), 'utf8').trim())
    running.kill()
    expect(await ended).toBe('ended')
    const child = readFileSync(join(dir, 'child'), 'utf8').trim()
    const alive = (): boolean => {
      try {
        return !/^State:\s+Z/m.test(readFileSync(`/proc/${child}/status`, 'utf8'))
      } catch {
        return false
      }
    }
    await vi.waitUntil(() => !alive())
  })
})

describe('one download', () => {
  const info = JSON.stringify({ id: ID, title: 'Zoo', channel: 'jawed', channel_id: 'UC1', duration: 19, upload_date: '20050424', requested_formats: [{ filesize: 80 }, { filesize: 20 }] })
  const line = (status: string, bytes: number): string => `echo 'ST-PROGRESS|${status}|${bytes}|NA|NA|10|NA'`
  type Update = Parameters<Parameters<typeof startJob>[3]>
  let updates: Update
  let all: { progress?: number | null; processing: boolean }[]
  const start = (): ReturnType<typeof startJob> => {
    all = []
    return startJob(ytdlp, ID, downloadOptions(settings), (...args) => {
      updates = args
      if (args[0].progress !== undefined) all.push({ progress: args[0].progress, processing: args[1] })
    })
  }
  const temp = (): string => join(settings.folder, '.incomplete', ID)

  it('reports progress over both parts, then the finished file', async () => {
    const file = join(settings.folder, `Zoo [${ID}].mp4`)
    fake([
      line('finished', 5), // Subtitles come first and must not count.
      `echo 'ST-INFO|${info}'`, line('downloading', 40), line('finished', 80), line('downloading', 10), line('finished', 20),
      `mkdir -p "${temp()}"; printf 12345 > "${file}"; echo "ST-FILE|${file}"`
    ].join('\n'))
    const video = await start().done
    expect(video).toMatchObject({
      id: ID, title: 'Zoo', channel: 'jawed', channelId: 'UC1', uploadDate: '2005-04-24', filePath: file, folder: settings.folder, fileSize: 5, audioOnly: false
    })
    expect(all.slice(1)).toEqual([
      { progress: 0.4, processing: false }, { progress: 0.8, processing: false }, { progress: 0.9, processing: false }, { progress: 1, processing: true }
    ])
    expect(updates[1]).toBe(true)
    expect(readdirSync(settings.folder)).toEqual([`Zoo [${ID}].mp4`]) // The temporary folder is gone.
  })
  it('never shows progress going backwards', async () => {
    fake([`echo 'ST-INFO|${info}'`, line('downloading', 50), line('downloading', 30), line('downloading', 60)].join('\n'))
    await start().done.catch(() => {})
    expect(all.map((update) => update.progress)).toEqual([0.5, 0.5, 0.6])
  })
  it('keeps the partial files when stopped, so it can continue', async () => {
    fake(`mkdir -p "${temp()}"; touch "${temp()}/part"; echo 'ST-INFO|${info}'; exec sleep 30`)
    const job = start()
    const ended = job.done.then(() => 'finished', () => 'stopped')
    await vi.waitUntil(() => existsSync(join(temp(), 'part')))
    job.stop()
    expect(await ended).toBe('stopped')
    expect(existsSync(join(temp(), 'part'))).toBe(true)
  })
  it('never starts yt-dlp if it is stopped right away', async () => {
    fake('echo')
    const job = start()
    job.stop()
    await expect(job.done).rejects.toThrow('Stopped')
    expect(calls()).toEqual([])
  })
  it('explains what went wrong', async () => {
    fake('echo "ERROR: unable to write data: [Errno 28] No space left on device" >&2; exit 1')
    await expect(start().done).rejects.toThrow('The disk is full.')
    fake('exit 0')
    await expect(start().done).rejects.toThrow(/did not report a file/)
    settings.folder = '/proc/nope'
    await expect(start().done).rejects.toThrow(/cannot be created/)
  })
  it('adds the extra options of this moment, not of when it was queued', async () => {
    fake('exit 0')
    settings.extraArgs = '--sleep-interval "7"'
    await start().done.catch(() => {})
    const [args] = calls()
    expect(args![args!.indexOf('--sleep-interval') + 1]).toBe('7')
  })
})

describe.skipIf(checkTools().missing.includes('ffmpeg'))('chapters in real files', () => {
  it.each(['mp4', 'mkv', 'webm', 'mp3'])('reads them from %s', async (type) => {
    const chapter = (start: number, end: number, title: string): string => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${start}\nEND=${end}\ntitle=${title}\n`
    writeFileSync(join(dir, 'meta'), `;FFMETADATA1\n${chapter(0, 500, 'Begin')}${chapter(500, 1500, 'Über uns')}${chapter(1500, 2000, type === 'mkv' ? '' : 'End')}`)
    const file = join(dir, `x.${type}`)
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=2', '-i', join(dir, 'meta'), '-map_metadata', '1', '-map_chapters', '1', file])
    expect(await readChapters(file)).toEqual([{ start: 0, title: 'Begin' }, { start: 0.5, title: 'Über uns' }, { start: 1.5, title: type === 'mkv' ? 'Chapter 3' : 'End' }])
  })
  it('finds none in a file without, or with only one', async () => {
    const file = join(dir, 'x.m4a')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', file])
    expect(await readChapters(file)).toEqual([])
    writeFileSync(join(dir, 'meta'), ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1000\ntitle=All\n')
    const single = join(dir, 'single.mkv')
    execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-i', join(dir, 'meta'), '-map_chapters', '1', single])
    expect(await readChapters(single)).toEqual([])
  })
})

describe.skipIf(checkTools().missing.includes('ffmpeg'))('subtitles in real files', () => {
  it.each(['mp4', 'webm', 'mkv'])('reads all languages from %s', async (type) => {
    const cue = (text: string): string => `WEBVTT\n\n00:00.500 --> 00:01.500\n${text}\n`
    writeFileSync(join(dir, 'a.vtt'), cue('Hello\nyou'))
    writeFileSync(join(dir, 'b.vtt'), cue('Grüße'))
    const file = join(dir, `x: 100%.${type}`)
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=2', '-i', join(dir, 'a.vtt'), '-i', join(dir, 'b.vtt'),
      '-map', '0', '-map', '1', '-map', '2', '-c:a', type === 'mp4' ? 'aac' : 'libopus', '-c:s', type === 'mp4' ? 'mov_text' : 'webvtt',
      '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=ger', `file:${file}`])
    expect(await readSubtitles(file)).toEqual([
      { language: 'eng', cues: [{ start: 0.5, end: 1.5, text: 'Hello\nyou' }] }, { language: 'ger', cues: [{ start: 0.5, end: 1.5, text: 'Grüße' }] }
    ])
  })
  it('leaves out languages without any text', async () => {
    writeFileSync(join(dir, 'a.srt'), '1\n00:00:00,500 --> 00:00:01,500\nHello\n')
    writeFileSync(join(dir, 'b.srt'), '1\n00:00:00,500 --> 00:00:01,500\n \n')
    const file = join(dir, 'x.mkv')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=2', '-i', join(dir, 'a.srt'), '-i', join(dir, 'b.srt'),
      '-map', '0', '-map', '1', '-map', '2', '-c:s', 'srt', file])
    expect(await readSubtitles(file)).toHaveLength(1)
  })
  it('finds nothing in a file without subtitles', async () => {
    const file = join(dir, 'x.m4a')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', file])
    expect(await readSubtitles(file)).toEqual([])
  })
})
