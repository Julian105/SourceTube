import type { Settings } from '../shared/settings'
import type { VideoSummary } from '../shared/types'

const MAX_NAMES = 3

/** Linux desktops read the text below the heading as simple HTML. */
const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

interface NotifierOptions {
  settings(): Pick<Settings, 'notifyFinished' | 'notifyNew'>
  /** Whether you are looking at SourceTube. Then the window itself already says it. */
  focused(): boolean
  show(title: string, body: string, onClick: () => void): void
  /** Brings the window to the front with this video, or with the subscriptions. */
  open(video: VideoSummary | null): void
}

/** Decides what is worth a desktop notification, and how it is worded. */
export class Notifier {
  constructor(private o: NotifierOptions) {}

  finished(video: VideoSummary): void {
    if (this.o.settings().notifyFinished) this.show('Download finished', video.title, video)
  }

  /** The new videos of one check, summed up in a single notification. */
  newVideos(videos: VideoSummary[]): void {
    const [first] = videos
    if (!first || !this.o.settings().notifyNew) return
    if (videos.length === 1) return this.show(`New video from ${first.channel}`, first.title, first)
    const channels = [...new Set(videos.map((video) => video.channel))]
    const others = channels.length - MAX_NAMES
    this.show(`${videos.length} new videos`, channels.slice(0, MAX_NAMES).join(', ') + (others > 0 ? ` and ${others} more` : ''), null)
  }

  private show(title: string, body: string, video: VideoSummary | null): void {
    if (!this.o.focused()) this.o.show(title, escape(body), () => this.o.open(video))
  }
}
