import type { ImportResult, SubscriptionStatus } from '../shared/types'
import type { ChannelStore } from './channelStore'
import { fetchFeed, type Fetch } from './feeds'
import type { ImportedChannel } from './freetube'

const PARALLEL = 4

interface SubscriptionsOptions {
  store: ChannelStore
  fetch: Fetch
  online(): boolean
  /** Minutes between checks. 0: only when asked. */
  interval(): number
  onStatus(status: SubscriptionStatus): void
  onFeed(): void
}

/** Keeps the list of channels and checks their feeds. */
export class Subscriptions {
  private state: SubscriptionStatus = { checking: false, done: 0, total: 0, lastCheck: null, hold: null }
  private again = false

  constructor(private o: SubscriptionsOptions) {}

  status(): SubscriptionStatus {
    return this.state
  }

  setHold(hold: string | null): void {
    if (hold !== this.state.hold) this.update({ hold })
  }

  subscribe(id: string, name: string): void {
    this.o.store.add(id, name)
    this.o.onFeed()
    void this.check([id])
  }

  unsubscribe(id: string): void {
    this.o.store.remove(id)
    this.o.onFeed()
  }

  importChannels(channels: ImportedChannel[]): ImportResult {
    const added = channels.filter(({ id, name }) => this.o.store.add(id, name))
    this.o.onFeed()
    if (added.length) void this.check()
    return { added: added.length, known: channels.length - added.length }
  }

  /** Called regularly; checks only when it is time. */
  async checkIfDue(now = Date.now()): Promise<void> {
    const minutes = this.o.interval()
    const { lastCheck, checking } = this.state
    if (checking || !this.o.online()) return
    // Once at startup, unless checking is turned off.
    if (minutes && (lastCheck === null || now - lastCheck >= minutes * 60_000)) await this.check()
  }

  /** Checks these channels, or all of them. */
  async check(only?: string[]): Promise<void> {
    if (this.state.checking) {
      this.again = true // Include whatever was added meanwhile.
      return
    }
    const ids = only ?? this.o.store.list().map((channel) => channel.id)
    this.update({ checking: true, done: 0, total: ids.length })
    const waiting = [...ids]
    const work = async (): Promise<void> => {
      for (let id = waiting.shift(); id && this.o.online(); id = waiting.shift()) {
        try {
          const feed = await fetchFeed(this.o.fetch, id)
          this.o.store.saveFeed(id, feed.name, feed.videos)
        } catch (error) {
          this.o.store.setError(id, describe(error))
        }
        this.update({ done: this.state.done + 1 })
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, work))
    this.update({ checking: false, lastCheck: only ? this.state.lastCheck : Date.now() })
    this.o.onFeed()
    if (this.again) {
      this.again = false
      await this.check()
    }
  }

  private update(patch: Partial<SubscriptionStatus>): void {
    this.state = { ...this.state, ...patch }
    this.o.onStatus(this.state)
  }
}

const describe = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  return /net::|fetch failed|timeout|aborted/i.test(message) ? 'YouTube could not be reached.' : message
}
