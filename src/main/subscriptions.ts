import type { ImportResult, SubscriptionStatus } from '../shared/types'
import type { ChannelStore } from './channelStore'
import { fetchFeed, type Fetch } from './feeds'
import type { ImportedChannel } from './freetube'

const PARALLEL = 4
const TRY_AGAIN_AFTER = 5 * 60_000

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
  /** When the last check of all channels got nowhere, for example because the computer was offline. */
  private failedAt: number | null = null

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
    if (!minutes) return
    if (this.failedAt !== null) {
      if (now - this.failedAt >= TRY_AGAIN_AFTER) await this.check()
    } else if (lastCheck === null || now - lastCheck >= minutes * 60_000) await this.check() // Null: at startup.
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
    let reached = ids.length === 0
    const work = async (): Promise<void> => {
      for (let id = waiting.shift(); id && this.o.online(); id = waiting.shift()) {
        try {
          const feed = await fetchFeed(this.o.fetch, id)
          this.o.store.saveFeed(id, feed.name, feed.videos)
          reached = true
        } catch (error) {
          if (!isUnreachable(error)) reached = true
          this.o.store.setError(id, describe(error))
        }
        this.update({ done: this.state.done + 1 })
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, work))
    let { lastCheck } = this.state
    if (!only) {
      const complete = reached && !waiting.length
      if (complete) lastCheck = Date.now()
      this.failedAt = complete ? null : Date.now()
    }
    this.update({ checking: false, lastCheck })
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

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const isUnreachable = (error: unknown): boolean => /net::|fetch failed|timeout|aborted/i.test(text(error))
const describe = (error: unknown): string => (isUnreachable(error) ? 'YouTube could not be reached.' : text(error))
