import type { DownloadOptions } from '../shared/settings'
import type { DownloadProgress, DownloadState, VideoSummary } from '../shared/types'
import type { QueuedDownload, StoredVideo } from './db'
import { removePartialFiles, type DownloadJob, type ReportProgress } from './downloadJob'
import { isPermanent } from './ytdlpFormat'

const RETRY_AFTER = 30 * 60_000
const MAX_RETRIES = 3

const NO_PROGRESS: DownloadProgress = { progress: null, downloadedBytes: 0, totalBytes: null, speed: null, eta: null }

interface Entry {
  state: DownloadState
  job: DownloadJob | null
  /** Resolves once the job has fully ended, however it ended. */
  ended: Promise<void>
  /** How many are waiting for it to stop, such as a cancel during a lost connection. It must not start again before all are done. */
  halting: number
}

export interface QueueOptions {
  store: { queue(): QueuedDownload[]; saveQueued(item: QueuedDownload): void; removeQueued(id: string): void }
  startJob(id: string, options: DownloadOptions, report: ReportProgress): DownloadJob
  parallel(): number
  /** False while the connection is down: downloads wait instead of failing. */
  online(): boolean
  onChange(states: DownloadState[]): void
  onFinished(video: StoredVideo): Promise<void>
}

/** Decides what downloads when, and remembers it across restarts. */
export class Queue {
  private entries = new Map<string, Entry>()
  private timer: NodeJS.Timeout | null = null
  private closed = false

  constructor(private o: QueueOptions) {
    for (const item of o.store.queue()) this.entries.set(item.video.id, newEntry(item))
  }

  list(): DownloadState[] {
    return [...this.entries.values()].map((entry) => entry.state)
  }

  has(id: string): boolean {
    return this.entries.has(id)
  }

  /** How many are downloading or waiting to. */
  unfinished(): number {
    return this.list().filter((state) => state.status !== 'paused' && state.status !== 'error').length
  }

  add(video: VideoSummary, options: DownloadOptions, auto = false): void {
    const existing = this.entries.get(video.id)
    if (existing && (existing.state.status !== 'error' || existing.halting)) return
    const entry = newEntry({ video, options, auto, status: 'queued', error: null, retries: 0, retryAt: null })
    this.entries.set(video.id, entry)
    this.save(entry)
    this.next()
  }

  async pause(id: string): Promise<void> {
    const entry = this.entries.get(id)
    if (!entry || !['queued', 'downloading'].includes(entry.state.status)) return
    await this.halt(entry, () => this.setStatus(entry, 'paused'))
    this.next()
  }

  resume(id: string): void {
    const entry = this.entries.get(id)
    if (!entry || entry.halting || !['paused', 'error'].includes(entry.state.status)) return
    entry.state.retries = 0
    this.setStatus(entry, 'queued')
    this.next()
  }

  /** Failed automatic downloads whose time to be tried again has come. */
  due(now = Date.now()): VideoSummary[] {
    return this.list().filter(({ status, retryAt }) => status === 'error' && retryAt !== null && retryAt <= now)
      .map((state) => state.video)
  }

  /** Leaves a failed download as it is, instead of trying it again by itself. */
  giveUp(id: string): void {
    const entry = this.entries.get(id)
    if (entry?.state.status !== 'error') return
    entry.state.retryAt = null
    this.save(entry)
    this.notify()
  }

  retry(id: string): void {
    const entry = this.entries.get(id)
    if (entry?.state.status !== 'error' || entry.halting) return
    entry.state.retries++
    this.setStatus(entry, 'queued')
    this.next()
  }

  async cancel(id: string): Promise<void> {
    const entry = this.entries.get(id)
    const remove = (): void => {
      this.entries.delete(id)
      this.o.store.removeQueued(id)
    }
    if (!entry || !(await this.halt(entry, remove))) return
    await removePartialFiles(id, entry.state.options.folder)
    this.next()
  }

  /** The connection was cut or changed: running downloads start over from their partial files. */
  async restartRunning(): Promise<void> {
    const running = [...this.entries.values()].filter((entry) => entry.state.status === 'downloading')
    await Promise.all(running.map((entry) => this.halt(entry, () => {
      if (entry.state.status !== 'paused') this.setStatus(entry, 'queued') // Unless it was paused meanwhile.
    })))
    this.next()
  }

  /** Starts waiting downloads while there is room. Safe to call at any time. */
  next(): void {
    if (this.closed) return
    const entries = [...this.entries.values()]
    let free = this.o.parallel() - entries.filter((entry) => entry.job).length
    for (const entry of entries) {
      if (free <= 0 || !this.o.online()) break
      if (entry.state.status !== 'queued' || entry.halting || entry.job) continue
      free--
      this.run(entry)
    }
    this.notify()
  }

  /** Called when the app quits. Unfinished downloads stay saved as waiting. */
  close(): void {
    this.closed = true
    for (const entry of this.entries.values()) entry.job?.stop()
  }

  private run(entry: Entry): void {
    const { state } = entry
    Object.assign(state, NO_PROGRESS, { status: 'downloading', error: null })
    const job = this.o.startJob(state.video.id, state.options, (update, processing) => {
      Object.assign(state, update)
      if (update.video) this.save(entry) // A pasted link has no title until now.
      if (processing) state.status = 'processing'
      this.notify()
    })
    entry.job = job
    entry.ended = job.done.then(
      async (video) => {
        entry.job = null
        await this.o.onFinished({ ...video, auto: state.auto }).catch((error: unknown) => console.error('Could not save the video', error))
        this.entries.delete(video.id)
        this.o.store.removeQueued(video.id)
      },
      (error: unknown) => {
        entry.job = null
        if (entry.halting || this.closed) return
        // Lost the connection rather than failed: wait for it to come back.
        if (!this.o.online()) this.setStatus(entry, 'queued')
        else this.setStatus(entry, 'error', error instanceof Error ? error.message : String(error))
      }
    ).then(() => this.next())
  }

  /**
   * Stops an entry, then does what it was stopped for. Returns false if it is gone, because it finished or was cancelled.
   * "then" runs before anything else can start the entry again. Doing it after awaiting this function would be too late.
   */
  private async halt(entry: Entry, then: () => void): Promise<boolean> {
    entry.halting++
    entry.job?.stop()
    await entry.ended
    const present = this.entries.get(entry.state.video.id) === entry
    if (present) then()
    entry.halting--
    return present
  }

  private setStatus(entry: Entry, status: 'queued' | 'paused' | 'error', error: string | null = null): void {
    const { auto, retries } = entry.state
    const again = status === 'error' && auto && retries < MAX_RETRIES && !isPermanent(error ?? '')
    Object.assign(entry.state, { status, error, speed: null, eta: null, retryAt: again ? Date.now() + RETRY_AFTER : null })
    this.save(entry)
    this.notify()
  }

  private save({ state }: Entry): void {
    const status = state.status === 'paused' || state.status === 'error' ? state.status : 'queued'
    this.o.store.saveQueued({ video: state.video, options: state.options, auto: state.auto, status, error: state.error, retries: state.retries, retryAt: state.retryAt })
  }

  /** Progress arrives many times a second; the window needs far fewer updates. */
  private notify(): void {
    this.timer ??= setTimeout(() => {
      this.timer = null
      if (!this.closed) this.o.onChange(this.list())
    }, 150)
  }
}

const newEntry = (item: QueuedDownload): Entry => ({
  state: { ...item, ...NO_PROGRESS }, job: null, ended: Promise.resolve(), halting: 0
})
