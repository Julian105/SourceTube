import { computed, reactive } from 'vue'
import type { ChannelOptions, FeedVideo, Subscription, SubscriptionStatus } from '../../../shared/types'
import { plain, store } from './state'

const STEP = 60

export const subs = reactive({
  channels: [] as Subscription[],
  feed: [] as FeedVideo[],
  limit: STEP,
  status: null as SubscriptionStatus | null
})

export const channelById = computed(() => new Map(subs.channels.map((channel) => [channel.id, channel])))

export async function refreshSubscriptions(): Promise<void> {
  const [channels, feed] = await Promise.all([
    window.api.subscriptions(),
    window.api.feed(subs.limit, store.settings?.feedShorts ?? true)
  ])
  Object.assign(subs, { channels, feed })
}

export async function showMoreFeed(): Promise<void> {
  subs.limit += STEP
  await refreshSubscriptions()
}

export async function updateChannel(id: string, patch: Partial<ChannelOptions>): Promise<void> {
  await window.api.updateSubscription(id, plain(patch))
  await refreshSubscriptions()
}
