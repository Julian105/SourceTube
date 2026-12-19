import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Chapter } from '../shared/types'

/** Reads the chapters inside a video file. yt-dlp puts them there along with the other details. */
export async function readChapters(path: string): Promise<Chapter[]> {
  const { stdout } = await promisify(execFile)('ffprobe', ['-v', 'error', '-show_chapters', '-of', 'json', `file:${path}`], { timeout: 30_000 })
  const found = (JSON.parse(stdout) as { chapters?: { start_time: string; tags?: { title?: string } }[] }).chapters ?? []
  if (found.length < 2) return [] // A single one is no help.
  return found.map(({ start_time, tags }, i) => ({ start: Math.round(Number(start_time) * 1000) / 1000, title: tags?.title?.trim() || `Chapter ${i + 1}` }))
}
