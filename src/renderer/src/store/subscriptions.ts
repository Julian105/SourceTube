import { computed, reactive } from 'vue'
import type { ChannelOptions, FeedKind, FeedVideo, Subscription, SubscriptionStatus } from '../../../shared/types'
import { plain } from './state'

const STEP = 60

export const subs = reactive({
  channels: [] as Subscription[],
  videos: [] as FeedVideo[],
  shorts: [] as FeedVideo[],
  limits: { videos: STEP, shorts: STEP },
  status: null as SubscriptionStatus | null
})

export const channelById = computed(() => new Map(subs.channels.map((channel) => [channel.id, channel])))

export async function refreshSubscriptions(): Promise<void> {
  const [channels, videos, shorts] = await Promise.all([
    window.api.subscriptions(),
    window.api.feed('videos', subs.limits.videos),
    window.api.feed('shorts', subs.limits.shorts)
  ])
  Object.assign(subs, { channels, videos, shorts })
}

export async function showMoreFeed(kind: FeedKind): Promise<void> {
  subs.limits[kind] += STEP
  await refreshSubscriptions()
}

export async function updateChannel(id: string, patch: Partial<ChannelOptions>): Promise<void> {
  await window.api.updateSubscription(id, plain(patch))
  await refreshSubscriptions()
}
