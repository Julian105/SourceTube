import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import type { SubtitleCue, SubtitleTrack } from '../shared/types'

const TEXT_CODECS = ['mov_text', 'webvtt', 'subrip', 'ass']
const MAX_TRACKS = 20

/** Reads the subtitles inside a video file. The built-in player cannot do that by itself. */
export async function readSubtitles(path: string): Promise<SubtitleTrack[]> {
  const { stdout } = await promisify(execFile)('ffprobe', [
    '-v', 'error', '-select_streams', 's', '-show_entries', 'stream=index,codec_name:stream_tags=language', '-of', 'json', `file:${path}`
  ], { timeout: 30_000 })
  const streams = ((JSON.parse(stdout) as { streams?: { index: number; codec_name: string; tags?: { language?: string } }[] }).streams ?? [])
    .filter((stream) => TEXT_CODECS.includes(stream.codec_name)).slice(0, MAX_TRACKS)
  if (!streams.length) return []
  // Each track gets its own pipe, so the file is read only once.
  const outputs = streams.flatMap((stream, i) => ['-map', `0:${stream.index}`, '-f', 'webvtt', `pipe:${i + 3}`])
  const child = spawn('ffmpeg', ['-v', 'error', '-nostdin', '-i', `file:${path}`, ...outputs], {
    stdio: ['ignore', 'ignore', 'ignore', ...streams.map(() => 'pipe' as const)]
  })
  const texts = streams.map(async (_, i) => {
    let text = ''
    for await (const chunk of (child.stdio[i + 3] as NodeJS.ReadableStream).setEncoding('utf8')) text += chunk
    return text
  })
  await new Promise<void>((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('The subtitles could not be read.'))))
  })
  const cues = (await Promise.all(texts)).map(parseVtt)
  return streams.map((stream, i) => ({ language: stream.tags?.language ?? 'und', cues: cues[i]! })).filter((track) => track.cues.length)
}

const seconds = (time: string): number => time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)

export function parseVtt(text: string): SubtitleCue[] {
  return text.replace(/\r/g, '').split(/\n{2,}/).flatMap((block): SubtitleCue[] => {
    const match = /(?:^|\n)([\d:.]+) --> ([\d:.]+).*\n([\s\S]+)/.exec(block)
    return match ? [{ start: seconds(match[1]!), end: seconds(match[2]!), text: match[3]!.trim() }] : []
  })
}
