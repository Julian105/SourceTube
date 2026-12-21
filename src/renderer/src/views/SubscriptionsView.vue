<script setup lang="ts">
import { computed, ref } from 'vue'
import type { FeedKind } from '../../../shared/types'
import ChannelTile from '../components/ChannelTile.vue'
import ImportFreeTube from '../components/ImportFreeTube.vue'
import TabBar from '../components/TabBar.vue'
import VideoCard from '../components/VideoCard.vue'
import VideoSize from '../components/VideoSize.vue'
import { ago, count } from '../format'
import { channelLabel } from '../channelLabel'
import { chooseGroup, errorText, feedLimit, groupNames, openChannel, showMoreFeed, store, subs } from '../store'

const tab = ref<FeedKind | 'channels'>('videos')
const feed = computed(() => (tab.value === 'channels' ? [] : subs[tab.value]))
const more = computed(() => tab.value !== 'channels' && feed.value.length >= feedLimit(tab.value))
const tabs = computed<[FeedKind | 'channels', string][]>(() => [
  ['videos', 'Videos'], ['shorts', 'Shorts'], ['channels', `Channels (${subs.channels.length})`]
])
const shownChannels = computed(() => subs.channels.filter((channel) => !subs.group || channel.groups.includes(subs.group)))
const problem = ref('')
const failed = computed(() => subs.channels.filter((channel) => channel.error).length)
const summary = computed(() => {
  const status = subs.status
  if (status?.checking) return `Checking ${status.done} of ${count(status.total, 'channel')}…`
  return status?.lastCheck ? `Checked ${ago(status.lastCheck)}` : 'Not checked yet'
})

async function act(action: () => Promise<unknown>): Promise<void> {
  problem.value = ''
  try {
    await action()
  } catch (error) {
    problem.value = errorText(error)
  }
}
const check = (): Promise<void> => act(() => window.api.checkFeeds())
const showMore = (): Promise<void> => act(async () => {
  if (tab.value !== 'channels') await showMoreFeed(tab.value)
})
</script>

<template>
  <header class="page-head">
    <h1>Subscriptions</h1>
    <template v-if="subs.channels.length">
      <span class="meta" role="status">{{ summary }}</span>
      <VideoSize v-if="tab !== 'channels'" />
      <button class="icon" aria-label="Check for new videos" title="Check for new videos" :disabled="subs.status?.checking" @click="check">
        <svg viewBox="0 0 24 24" :class="{ turning: subs.status?.checking }"><path d="M19 12a7 7 0 1 1-2-5l2 2m0-5v5h-5" /></svg>
      </button>
    </template>
  </header>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  <template v-if="!subs.channels.length">
    <p class="meta">No subscriptions yet. Open a video, select its channel and press Subscribe, or paste a channel link into the search bar.</p>
    <ImportFreeTube />
  </template>
  <template v-else>
    <p v-if="subs.status?.hold" class="notice" role="status">{{ subs.status.hold }}</p>
    <TabBar :tabs="tabs" :selected="tab" label="Subscriptions" @select="tab = $event" />
    <label v-if="groupNames.length" class="tools">
      Group
      <select :value="subs.group" @change="act(() => chooseGroup(($event.target as HTMLSelectElement).value))">
        <option value="">All channels</option>
        <option v-for="name in groupNames" :key="name" :value="name">{{ name }}</option>
      </select>
    </label>
    <p v-if="failed" class="meta">{{ count(failed, 'channel') }} could not be checked. See Channels for the reason.</p>
    <template v-if="tab !== 'channels'">
      <div class="grid">
        <VideoCard v-for="video in feed" :key="video.id" :video="video" />
      </div>
      <p v-if="!feed.length && !subs.status?.checking" class="meta">Nothing here yet.</p>
      <button v-if="more" class="more" @click="showMore">Show more</button>
    </template>
    <ul v-else-if="store.settings?.channelPictures" class="tiles">
      <ChannelTile v-for="channel in shownChannels" :key="channel.id" :channel="channel" />
    </ul>
    <ul v-else class="channels">
      <li v-for="channel in shownChannels" :key="channel.id">
        <button class="link" @click="openChannel(channel.id, channel.name)">{{ channel.name }}</button>
        <span v-if="channel.groups.length" class="meta">{{ channel.groups.join(', ') }}</span>
        <span v-if="store.settings" class="meta" :title="channelLabel(channel, store.settings).reason">{{ channelLabel(channel, store.settings).label }}</span>
        <span v-if="channel.error" class="error">{{ channel.error }}</span>
      </li>
    </ul>
  </template>
</template>
