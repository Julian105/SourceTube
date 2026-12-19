import type { Chapter } from '../../shared/types'

const SAVE_EVERY = 5
const END_SHARE = 0.95

export function parseSpeed(text: string | null): number {
  const speed = Number(text)
  return speed >= 0.25 && speed <= 4 ? speed : 1
}

/** Under which name the speed is remembered. */
export const speedKey = (perChannel: boolean, channelId: string | undefined): string => (perChannel && channelId ? `speed:${channelId}` : 'speed')

/** The chapter at this time, or -1 before the first one. */
export const currentChapter = (chapters: Chapter[], time: number): number => chapters.findLastIndex((chapter) => chapter.start <= time)

/** Decides when the position in the video is saved. All times are in seconds. */
export class WatchProgress {
  private last = 0
  /** Once a looping video has started over, it counts as watched. Where you stop it then means nothing. */
  private repeated = false

  constructor(private savedAt: number, private store: (position: number, duration: number) => Promise<void>) {}

  /** Called several times a second while the video plays. */
  tick(time: number, duration: number, loop: boolean): void {
    const wasAtEnd = this.last >= duration * END_SHARE || duration - this.last < 1
    if (loop && !this.repeated && wasAtEnd && time < this.last) {
      this.repeated = true
      void this.store(duration, duration)
    }
    this.last = time
    if (Math.abs(time - this.savedAt) >= SAVE_EVERY) void this.save(time, duration)
  }

  async save(time: number, duration: number): Promise<void> {
    if (this.repeated || !(duration > 0) || time < 1) return
    this.savedAt = time
    await this.store(time, duration)
  }
}
