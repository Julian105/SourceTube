import { constants } from 'node:fs'
import { access, copyFile, mkdir, rename, rm, rmdir, stat, unlink } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { MoveState } from '../shared/types'
import { thumbnailUrl } from '../shared/videoId'
import type { Database } from './db'
import { checkFolder } from './folder'

const WATCHED_SHARE = 0.95

interface LibraryOptions {
  removeThumbnail(id: string): Promise<void>
  onChange(): void
  onMove(state: MoveState): void
}

/** Looks after videos that are already on disk. */
export class Library {
  private moving = false
  private stopRequested = false

  constructor(private db: Database, private o: LibraryOptions) {}

  /** Deletes the file for good. The entry is only dropped once the file is really gone. */
  async remove(id: string): Promise<void> {
    if (this.moving) throw new Error('Videos are being moved. Wait for that to finish, or stop it first.')
    const video = this.db.video(id)
    if (!video) return
    await rm(video.filePath, { force: true })
    this.db.removeVideo(id)
    await this.o.removeThumbnail(id).catch(() => {})
    this.o.onChange()
  }

  forgetMissing(): void {
    for (const video of this.db.videos()) if (video.missing) this.db.removeVideo(video.id)
    this.o.onChange()
  }

  saveProgress(id: string, position: number, duration: number): void {
    const video = this.db.video(id)
    if (!video || !(position >= 0) || !(duration > 0)) return
    const { title, channel, viewCount, live } = video
    const watched = position >= duration * WATCHED_SHARE
    this.db.saveHistory({
      video: { id, title, channel, duration: video.duration ?? duration, viewCount, live, thumbnail: thumbnailUrl(id) },
      position: watched ? 0 : position, // Next time, start from the beginning.
      watched,
      watchedAt: Date.now()
    })
  }

  stopMoving(): void {
    this.stopRequested = true
  }

  /** Moves the videos in one folder to another, one at a time. A failure leaves the original in place. */
  async move(from: string, to: string): Promise<void> {
    if (this.moving) return
    const videos = this.db.videos().filter((video) => !video.missing && dirname(video.filePath) === from)
    if (from === to || !videos.length) return
    this.moving = true
    this.stopRequested = false
    const state: MoveState = { running: true, done: 0, total: videos.length, error: null }
    const report = (): void => this.o.onMove({ ...state })
    report()
    try {
      const folder = await checkFolder(to)
      if (!folder.ok) throw new Error(folder.message ?? 'The download folder cannot be used.')
      await mkdir(to, { recursive: true })
      for (const video of videos) {
        if (this.stopRequested) break
        this.db.setFilePath(video.id, await moveFile(video.filePath, to, (path) => this.db.setFilePath(video.id, path)))
        state.done++
        report()
      }
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException
      state.error = code === 'ENOSPC' ? 'The new drive is full. The remaining videos stay where they are.' : message
    } finally {
      this.moving = false
      state.running = false
      report()
      this.o.onChange()
    }
  }
}

/** onCopied runs when the new file is complete, before the original is deleted. */
async function moveFile(from: string, folder: string, onCopied: (path: string) => void): Promise<string> {
  const target = await freeName(join(folder, basename(from)))
  try {
    await rename(from, target)
    return target
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
  }
  // Another drive: copy under a temporary name, so that a half-copied file never looks finished.
  const temp = join(folder, '.incomplete', `move-${basename(from)}`)
  await mkdir(dirname(temp), { recursive: true })
  try {
    await copyFile(from, temp)
    if ((await stat(temp)).size !== (await stat(from)).size) throw new Error('A video was not copied completely.')
    await rename(temp, target)
  } finally {
    await rm(temp, { force: true })
    await rmdir(dirname(temp)).catch(() => {}) // Only succeeds once it is empty.
  }
  onCopied(target)
  await unlink(from)
  return target
}

/** Never overwrites a file that is already there. */
async function freeName(path: string): Promise<string> {
  const extension = extname(path)
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? path : `${path.slice(0, -extension.length || undefined)} (${n})${extension}`
    try {
      await access(candidate, constants.F_OK)
    } catch {
      return candidate
    }
  }
}
