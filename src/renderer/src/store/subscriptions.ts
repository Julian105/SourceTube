import { computed, reactive } from 'vue'
import type { ChannelOptions, FeedKind, FeedVideo, Subscription, SubscriptionStatus } from '../../../shared/types'
import { plain, store } from './state'

export const subs = reactive({
  channels: [] as Subscription[],
  videos: [] as FeedVideo[],
  shorts: [] as FeedVideo[],
  /** How often "Show more" was pressed, plus one. */
  pages: { videos: 1, shorts: 1 },
  status: null as SubscriptionStatus | null
})

export const channelById = computed(() => new Map(subs.channels.map((channel) => [channel.id, channel])))

export const feedLimit = (kind: FeedKind): number => subs.pages[kind] * (store.settings?.feedSize ?? 60)

export async function refreshSubscriptions(): Promise<void> {
  const [channels, videos, shorts] = await Promise.all([
    window.api.subscriptions(),
    window.api.feed('videos', feedLimit('videos')),
    window.api.feed('shorts', feedLimit('shorts'))
  ])
  Object.assign(subs, { channels, videos, shorts })
}

export async function showMoreFeed(kind: FeedKind): Promise<void> {
  subs.pages[kind]++
  await refreshSubscriptions()
}

export async function updateChannel(id: string, patch: Partial<ChannelOptions>): Promise<void> {
  await window.api.updateSubscription(id, plain(patch))
  await refreshSubscriptions()
}
