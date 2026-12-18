import { accessSync, constants } from 'node:fs'
import { delimiter, join } from 'node:path'
import type { ToolCheck } from '../shared/types'

const REQUIRED = ['yt-dlp', 'ffmpeg', 'ffprobe']
/** yt-dlp runs YouTube's player code with it. Without it, some formats are missing or downloads fail. */
const RECOMMENDED = ['deno']

const INSTALL: [packageManager: string, command: string][] = [
  ['pacman', 'sudo pacman -S yt-dlp ffmpeg deno'],
  ['dnf', 'sudo dnf install yt-dlp ffmpeg-free'],
  ['zypper', 'sudo zypper install yt-dlp ffmpeg'],
  ['apt', 'sudo apt install yt-dlp ffmpeg']
]

/** SourceTube uses the system's own programs, because yt-dlp needs updates more often than this app. */
export function checkTools(path = process.env.PATH ?? ''): ToolCheck {
  const folders = path.split(delimiter).filter(Boolean)
  const missing = (name: string): boolean => !folders.some((folder) => {
    try {
      accessSync(join(folder, name), constants.X_OK)
      return true
    } catch {
      return false
    }
  })
  return {
    // ffprobe comes with ffmpeg, so only name it if it is missing alone.
    missing: REQUIRED.filter((name) => missing(name) && !(name === 'ffprobe' && missing('ffmpeg'))),
    recommended: RECOMMENDED.filter(missing),
    install: INSTALL.find(([manager]) => !missing(manager))?.[1] ?? null
  }
}
