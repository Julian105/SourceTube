import { mkdir, rm, rmdir, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { DownloadOptions } from '../shared/settings'
import type { DownloadProgress, VideoSummary } from '../shared/types'
import type { StoredVideo } from './db'
import { checkFolder } from './folder'
import type { Ytdlp, YtdlpProcess } from './ytdlp'
import { downloadArgs, expectedBytes, FILE_PREFIX, INFO_PREFIX, parseDetails, parseProgress, parseSummary, tempFolder } from './ytdlpFormat'

export interface DownloadJob {
  done: Promise<StoredVideo>
  /** Stops it but keeps the partial files, so it can continue later. */
  stop(): void
}

export type ReportProgress = (update: Partial<DownloadProgress> & { video?: VideoSummary }, processing: boolean) => void

/** Downloads one video. Knows nothing about the queue. */
export function startJob(ytdlp: Ytdlp, id: string, options: DownloadOptions, report: ReportProgress): DownloadJob {
  let process: YtdlpProcess | null = null
  let stopped = false

  const run = async (): Promise<StoredVideo> => {
    const folder = await checkFolder(options.folder)
    if (!folder.ok) throw new Error(folder.message ?? 'The download folder cannot be used.')
    await mkdir(options.folder, { recursive: true })
    if (stopped) throw new Error('Stopped')

    let info: Record<string, unknown> | null = null
    let filePath = ''
    const track = progressTracker(report)
    process = ytdlp.run(downloadArgs(id, options, ytdlp.extraArgs()), (line) => {
      if (line.startsWith(INFO_PREFIX)) {
        info = JSON.parse(line.slice(INFO_PREFIX.length)) as Record<string, unknown>
        track.info(info)
      } else if (line.startsWith(FILE_PREFIX)) filePath = line.slice(FILE_PREFIX.length)
      else track.line(line)
    })
    await process.done
    if (!info || !filePath) throw new Error('yt-dlp finished but did not report a file.')
    const { size } = await stat(filePath)
    await removePartialFiles(id, options.folder)
    const { title, channel, channelId, duration, viewCount, description, uploadDate } = parseDetails(info)
    return {
      id, title, channel, channelId, duration, viewCount, description, uploadDate,
      filePath, folder: options.folder, fileSize: size, audioOnly: options.quality === 'audio', downloadedAt: Date.now()
    }
  }

  return {
    done: run(),
    stop: () => {
      stopped = true
      process?.kill()
    }
  }
}

/** Combines the separate video and audio downloads into one progress value. */
function progressTracker(report: ReportProgress): { info(info: Record<string, unknown>): void; line(line: string): void } {
  let total: number | null = null
  let parts = 1
  let finishedParts = 0
  let finishedBytes = 0
  let highest = 0
  return {
    info(info) {
      total = expectedBytes(info)
      finishedBytes = finishedParts = highest = 0 // Subtitles and the thumbnail came first.
      parts = (info.requested_formats as unknown[] | undefined)?.length ?? 1
      report({ totalBytes: total, video: parseSummary(info) }, false)
    },
    line(line) {
      const now = parseProgress(line)
      if (!now) return
      const downloadedBytes = finishedBytes + now.downloaded
      // Without a known size, count each part as an equal share.
      const share = total ? downloadedBytes / total : (finishedParts + (now.total ? now.downloaded / now.total : 0)) / parts
      highest = Math.min(1, Math.max(highest, share))
      const eta = total && now.speed ? Math.max(0, (total - downloadedBytes) / now.speed) : now.eta
      if (now.finished) {
        finishedBytes += now.downloaded
        finishedParts++
      }
      report({ progress: highest, downloadedBytes, speed: now.speed, eta }, finishedParts >= parts)
    }
  }
}

export async function removePartialFiles(id: string, folder: string): Promise<void> {
  const temp = tempFolder(folder, id)
  await rm(temp, { recursive: true, force: true })
  await rmdir(dirname(temp)).catch(() => {}) // Only succeeds once it is empty.
}
