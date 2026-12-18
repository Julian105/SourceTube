import { execFile } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const MAX_DEPTH = 6
const AUDIO = ['m4a', 'mp3', 'opus']
const MEDIA = /\.(mp4|webm|mkv|m4a|mp3|opus)$/i
// "Title [video ID].mp4", perhaps with " (2)" from avoiding a name clash.
// The last character of a video ID can only be one of these 16, which rules out most other tags in brackets.
const OURS = /^(.*?) ?\[([\w-]{10}[AEIMQUYcgkosw048])\](?: \(\d+\))?\.(\w+)$/

export interface FoundFile {
  id: string
  title: string
  path: string
  size: number
  modified: number
  audioOnly: boolean
}

export function parseFileName(name: string): Pick<FoundFile, 'id' | 'title' | 'audioOnly'> | null {
  const match = MEDIA.test(name) ? OURS.exec(name) : null
  if (!match) return null
  return { id: match[2]!, title: match[1] || match[2]!, audioOnly: AUDIO.includes(match[3]!.toLowerCase()) }
}

/** Finds downloaded videos by the ID in their file name. Hidden folders, such as unfinished downloads, are skipped. */
export async function scanFolder(folder: string): Promise<{ files: FoundFile[]; unrecognised: number }> {
  const files: FoundFile[] = []
  let unrecognised = 0
  const visit = async (path: string, depth: number): Promise<void> => {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const full = join(path, entry.name)
      if (entry.name.startsWith('.')) continue
      if (entry.isDirectory()) {
        // One unreadable subfolder should not stop the rest.
        if (depth < MAX_DEPTH) await visit(full, depth + 1).catch(() => {})
      } else if (entry.isFile() && MEDIA.test(entry.name)) {
        const parsed = parseFileName(entry.name)
        if (!parsed) {
          unrecognised++
          continue
        }
        const info = await stat(full).catch(() => null)
        if (info) files.push({ ...parsed, path: full, size: info.size, modified: info.mtimeMs })
      }
    }
  }
  await visit(folder, 0)
  return { files, unrecognised }
}

/** Reads the length from the file itself, so it works offline. */
export async function readDuration(path: string): Promise<number | null> {
  try {
    const { stdout } = await promisify(execFile)(
      'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `file:${path}`], { timeout: 15_000 })
    const seconds = Number.parseFloat(stdout)
    return Number.isFinite(seconds) ? seconds : null
  } catch {
    return null
  }
}
