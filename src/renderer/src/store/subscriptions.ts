import { computed, reactive } from 'vue'
import type { ChannelOptions, FeedKind, FeedVideo, Subscription, SubscriptionStatus } from '../../../shared/types'
import { plain, store } from './state'

export const subs = reactive({
  channels: [] as Subscription[],
  videos: [] as FeedVideo[],
  shorts: [] as FeedVideo[],
  /** Where the picture of a channel is, by its ID. */
  pictures: {} as Record<string, string>,
  /** Only this group is shown. Empty: all channels. */
  group: '',
  /** How often "Show more" was pressed, plus one. */
  pages: { videos: 1, shorts: 1 },
  status: null as SubscriptionStatus | null
})

export const channelById = computed(() => new Map(subs.channels.map((channel) => [channel.id, channel])))

export const groupNames = computed(() => [...new Set(subs.channels.flatMap((channel) => channel.groups ?? []))].sort((a, b) => a.localeCompare(b)))

export const feedLimit = (kind: FeedKind): number => subs.pages[kind] * (store.settings?.feedSize ?? 60)

export async function refreshSubscriptions(): Promise<void> {
  subs.channels = await window.api.subscriptions()
  if (!groupNames.value.includes(subs.group)) subs.group = ''
  const { group } = subs
  const only: [string?] = group ? [group] : []
  const [videos, shorts] = await Promise.all([
    window.api.feed('videos', feedLimit('videos'), ...only),
    window.api.feed('shorts', feedLimit('shorts'), ...only)
  ])
  if (group === subs.group) Object.assign(subs, { videos, shorts }) // Unless another group was chosen meanwhile.
}

export async function chooseGroup(group: string): Promise<void> {
  Object.assign(subs, { group, pages: { videos: 1, shorts: 1 } })
  await refreshSubscriptions()
}

export async function showMoreFeed(kind: FeedKind): Promise<void> {
  subs.pages[kind]++
  await refreshSubscriptions()
}

export async function updateChannel(id: string, patch: Partial<ChannelOptions>): Promise<void> {
  await window.api.updateSubscription(id, plain(patch))
  await refreshSubscriptions()
}
