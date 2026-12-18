import { mkdir, rm, rmdir, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { DownloadOptions, DownloadState, VideoSummary } from '../shared/types'
import type { Database } from './db'
import { checkFolder } from './folder'
import { runYtdlp, type YtdlpProcess } from './ytdlp'
import { downloadArgs, expectedBytes, FILE_PREFIX, INFO_PREFIX, parseDetails, parseProgress, tempFolder } from './ytdlpFormat'

const MAX_PARALLEL = 2

interface Job {
  state: DownloadState
  options: DownloadOptions
  process: YtdlpProcess | null
  cancelled: boolean
}

export class Downloads {
  private jobs = new Map<string, Job>()
  private timer: NodeJS.Timeout | null = null

  constructor(
    private db: Database,
    private saveThumbnail: (id: string) => Promise<void>,
    private onChange: (states: DownloadState[]) => void,
    private onFinished: () => void
  ) {}

  list(): DownloadState[] {
    return [...this.jobs.values()].map((job) => job.state)
  }

  start(video: VideoSummary, options: DownloadOptions): void {
    const existing = this.jobs.get(video.id)
    if (existing && existing.state.status !== 'error') return
    this.jobs.set(video.id, {
      state: {
        video, status: 'queued', progress: null, downloadedBytes: 0,
        totalBytes: null, speed: null, eta: null, error: null
      },
      options,
      process: null,
      cancelled: false
    })
    this.next()
  }

  /** Also used to dismiss a failed download. Removes its partial files. */
  async cancel(id: string): Promise<void> {
    const job = this.jobs.get(id)
    if (!job || job.cancelled) return
    job.cancelled = true
    if (job.process) {
      job.process.kill()
      await job.process.done.catch(() => {})
    }
    await this.cleanUp(id, job.options.folder)
    if (this.jobs.get(id) === job) this.jobs.delete(id)
    this.next()
  }

  private next(): void {
    const jobs = [...this.jobs.values()]
    let free = MAX_PARALLEL - jobs.filter((job) => ['downloading', 'processing'].includes(job.state.status)).length
    for (const job of jobs) {
      if (free <= 0) break
      if (job.state.status !== 'queued' || job.cancelled) continue
      free--
      job.state.status = 'downloading'
      void this.run(job)
    }
    this.notify()
  }

  private async run(job: Job): Promise<void> {
    const { state, options } = job
    const id = state.video.id
    try {
      const folder = await checkFolder(options.folder)
      if (!folder.ok) throw new Error(folder.message ?? 'The download folder cannot be used.')
      await mkdir(options.folder, { recursive: true })
      if (job.cancelled) return

      let info: Record<string, unknown> | null = null
      let filePath = ''
      let finishedBytes = 0
      let finishedParts = 0
      let parts = 1
      job.process = runYtdlp(downloadArgs(id, options), (line) => {
        if (line.startsWith(INFO_PREFIX)) {
          info = JSON.parse(line.slice(INFO_PREFIX.length)) as Record<string, unknown>
          state.totalBytes = expectedBytes(info)
          parts = (info.requested_formats as unknown[] | undefined)?.length ?? 1
        } else if (line.startsWith(FILE_PREFIX)) {
          filePath = line.slice(FILE_PREFIX.length)
        } else {
          const progress = parseProgress(line)
          if (!progress) return
          state.downloadedBytes = finishedBytes + progress.downloaded
          state.speed = progress.speed
          const total = state.totalBytes
          // Without a known size, count each part as an equal share.
          const share = total
            ? state.downloadedBytes / total
            : (finishedParts + (progress.total ? progress.downloaded / progress.total : 0)) / parts
          state.progress = Math.min(1, Math.max(state.progress ?? 0, share))
          state.eta = total && progress.speed ? Math.max(0, (total - state.downloadedBytes) / progress.speed) : progress.eta
          if (progress.finished) {
            finishedBytes += progress.downloaded
            finishedParts++
            if (finishedParts >= parts) state.status = 'processing'
          }
        }
        this.notify()
      })
      await job.process.done
      if (job.cancelled) return
      if (!info || !filePath) throw new Error('yt-dlp finished but did not report a file.')

      const { size } = await stat(filePath)
      await this.saveThumbnail(id).catch(() => {}) // Cosmetic: never fail a finished download over it.
      this.db.addVideo({
        ...parseDetails(info), id, filePath, fileSize: size,
        audioOnly: options.quality === 'audio', downloadedAt: Date.now()
      })
      await this.cleanUp(id, options.folder)
      this.jobs.delete(id)
      this.onFinished()
    } catch (error) {
      if (job.cancelled) return
      state.status = 'error'
      state.error = error instanceof Error ? error.message : String(error)
    } finally {
      if (!job.cancelled) this.next()
    }
  }

  private async cleanUp(id: string, folder: string): Promise<void> {
    const temp = tempFolder(folder, id)
    await rm(temp, { recursive: true, force: true })
    await rmdir(dirname(temp)).catch(() => {}) // Only succeeds once it is empty.
  }

  /** Progress arrives many times a second; the window needs far fewer updates. */
  private notify(): void {
    this.timer ??= setTimeout(() => {
      this.timer = null
      this.onChange(this.list())
    }, 150)
  }
}
