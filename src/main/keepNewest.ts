import type { ChannelOptions, LibraryVideo } from '../shared/types'

interface KeepNewestOptions {
  channel(id: string): ChannelOptions | null
  videos(): LibraryVideo[]
  remove(id: string): Promise<void>
}

/**
 * Deletes old videos of channels that are set to keep only the newest ones.
 * Runs only when a new automatic download is complete, so changing the setting never deletes anything by itself.
 */
export class KeepNewest {
  private playing: string | null = null

  constructor(private o: KeepNewestOptions) {}

  setPlaying(id: string, playing: boolean): void {
    if (playing) this.playing = id
    else if (this.playing === id) this.playing = null // The next video may already have started.
  }

  async run(channelId: string): Promise<void> {
    const channel = this.o.channel(channelId)
    if (!channel?.auto || !channel.keepNewest) return
    const videos = this.o.videos().filter((video) => video.channelId === channelId)
    for (const { id } of outdated(videos, channel.keepNewest)) {
      if (id !== this.playing) await this.o.remove(id)
    }
  }
}

/** Only automatic downloads count, and only ones you have watched to the end are ever given up. */
export function outdated(videos: LibraryVideo[], keep: number): LibraryVideo[] {
  return videos
    .filter((video) => video.auto && !video.missing && video.uploadDate)
    .sort((a, b) => b.uploadDate!.localeCompare(a.uploadDate!) || b.downloadedAt - a.downloadedAt)
    .slice(keep)
    .filter((video) => video.watched)
}
