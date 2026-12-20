import { constants } from 'node:fs'
import { access, copyFile, mkdir, rename, rm, rmdir, stat, unlink } from 'node:fs/promises'
import { basename, dirname, extname, join, relative } from 'node:path'
import type { MoveState, ScanResult, VideoDetails } from '../shared/types'
import { thumbnailUrl } from '../shared/videoId'
import type { Database } from './db'
import { checkFolder } from './folder'
import { readDuration, scanFolder } from './scan'

const WATCHED_SHARE = 0.95
/** Opening a watched video and closing it again soon does not count as watching it anew. */
const GLANCE_SHARE = 0.05
const MAX_FAILURES = 3

interface LibraryOptions {
  lookUp(id: string): Promise<VideoDetails>
  saveThumbnail(id: string): Promise<void>
  removeThumbnail(id: string): Promise<void>
  onChange(): void
  onMove(state: MoveState): void
}

/** Looks after videos that are already on disk. */
export class Library {
  private moving = false
  private stopRequested = false
  private scanning: Promise<ScanResult> | null = null
  private lookingUp = false

  constructor(private db: Database, private o: LibraryOptions) {}

  /** Marks a video to never be deleted automatically. You can still delete it yourself. */
  setKeep(id: string, keep: boolean): void {
    this.db.setKeep(id, keep)
    this.o.onChange()
  }

  /** Deletes the file for good. The entry is only dropped once the file is really gone. */
  async remove(id: string): Promise<void> {
    if (this.moving) throw new Error('Videos are being moved. Wait for that to finish, or stop it first.')
    const video = this.db.video(id)
    if (!video) return
    await rm(video.filePath, { force: true })
    this.db.removeVideo(id)
    await removeIfEmpty(video)
    await this.o.removeThumbnail(id).catch(() => {})
    this.o.onChange()
  }

  forgetMissing(): void {
    for (const video of this.db.videos()) if (video.missing) this.db.removeVideo(video.id)
    this.o.onChange()
  }

  /** Never deletes anything: it only adds videos and corrects where their files are. */
  scan(folder: string): Promise<ScanResult> {
    if (this.moving) return Promise.reject(new Error('Videos are being moved. Wait for that to finish, or stop it first.'))
    this.scanning ??= this.runScan(folder).finally(() => (this.scanning = null))
    return this.scanning
  }

  private async runScan(folder: string): Promise<ScanResult> {
    const { files, unrecognised } = await scanFolder(folder).catch(() => {
      throw new Error('The download folder cannot be read. Is its drive connected?')
    })
    const result: ScanResult = { added: 0, relinked: 0, unrecognised }
    for (const file of files) {
      const known = this.db.video(file.id)
      if (known && !known.missing) continue
      if (known) {
        this.db.relink(file.id, file.path, folder, file.size)
        result.relinked++
        continue
      }
      const duration = await readDuration(file.path)
      this.db.addVideo({
        id: file.id, title: file.title, channel: '', duration, viewCount: null, description: '', uploadDate: null,
        filePath: file.path, folder, fileSize: file.size, audioOnly: file.audioOnly, downloadedAt: Math.round(file.modified)
      })
      result.added++
    }
    this.o.onChange()
    void this.lookUpDetails()
    return result
  }

  /** Completes videos found by a scan, one at a time. Whatever fails is tried again at the next scan. */
  private async lookUpDetails(): Promise<void> {
    if (this.lookingUp) return
    this.lookingUp = true
    const tried = new Set<string>()
    let failures = 0
    try {
      while (failures < MAX_FAILURES) {
        const next = this.db.videos().find((video) => !video.channel && !video.missing && !tried.has(video.id))
        if (!next) break
        tried.add(next.id)
        await this.o.saveThumbnail(next.id).catch(() => {})
        try {
          const { title, channel, channelId, duration, viewCount, description, uploadDate } = await this.o.lookUp(next.id)
          const current = this.db.video(next.id) // It may have been deleted or moved meanwhile.
          if (current) {
            this.db.addVideo({
              ...current, title, channel, channelId, viewCount, description, uploadDate, duration: duration ?? current.duration
            })
          }
          failures = 0
        } catch {
          failures++ // Perhaps removed from YouTube. Several in a row: perhaps offline or refused, so stop asking.
        }
        this.o.onChange()
      }
    } finally {
      this.lookingUp = false
    }
  }

  saveProgress(id: string, position: number, duration: number): void {
    const video = this.db.video(id)
    if (!video || !(position >= 0) || !(duration > 0)) return
    if (video.watched && position < duration * GLANCE_SHARE) return
    const { title, channel, channelId, viewCount, live } = video
    const watched = position >= duration * WATCHED_SHARE
    this.db.saveHistory({
      video: { id, title, channel, channelId, duration: video.duration ?? duration, viewCount, live, thumbnail: thumbnailUrl(id) },
      position: watched ? 0 : position, // Next time, start from the beginning.
      watched,
      watchedAt: Date.now()
    })
  }

  stopMoving(): void {
    this.stopRequested = true
  }

  /** Moves the videos of one download folder to another, one at a time, keeping channel folders. A failure leaves the original in place. */
  async move(from: string, to: string): Promise<void> {
    await this.scanning?.catch(() => {}) // Whoever asked for the scan hears about its errors.
    if (this.moving) return
    const videos = this.db.videos().filter((video) => !video.missing && video.folder === from)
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
        const target = join(to, relative(from, dirname(video.filePath)))
        await mkdir(target, { recursive: true })
        const save = (path: string): void => this.db.setFilePath(video.id, path, to)
        save(await moveFile(video.filePath, target, join(to, '.incomplete'), save))
        await removeIfEmpty(video)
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

/** Removes the channel's folder after its last video, but never the download folder itself. */
async function removeIfEmpty({ filePath, folder }: { filePath: string; folder: string }): Promise<void> {
  const parent = dirname(filePath)
  if (parent.startsWith(join(folder, '/'))) await rmdir(parent).catch(() => {}) // Fails if anything is left in it.
}

/** onCopied runs when the new file is complete, before the original is deleted. */
async function moveFile(from: string, folder: string, tempFolder: string, onCopied: (path: string) => void): Promise<string> {
  const target = await freeName(join(folder, basename(from)))
  try {
    await rename(from, target)
    return target
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
  }
  // Another drive: copy under a temporary name, so that a half-copied file never looks finished.
  const temp = join(tempFolder, `move-${basename(from)}`)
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
