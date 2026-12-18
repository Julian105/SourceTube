<script setup lang="ts">
import { computed, ref } from 'vue'
import ImportFreeTube from '../components/ImportFreeTube.vue'
import VideoCard from '../components/VideoCard.vue'
import { ago, count } from '../format'
import { errorText, openChannel, refreshSubscriptions, saveSettings, showMoreFeed, store, subs } from '../store'

const tab = ref<'videos' | 'channels'>('videos')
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
const setShorts = (event: Event): Promise<void> => act(async () => {
  await saveSettings({ feedShorts: (event.target as HTMLInputElement).checked })
  await refreshSubscriptions()
})
</script>

<template>
  <h1>Subscriptions</h1>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  <template v-if="!subs.channels.length">
    <p class="meta">No subscriptions yet. Open a video, select its channel and press Subscribe, or paste a channel link into the search bar.</p>
    <ImportFreeTube />
  </template>
  <template v-else>
    <p v-if="subs.status?.hold" class="notice" role="status">{{ subs.status.hold }}</p>
    <div class="tools">
      <div class="tabs" role="group" aria-label="Show">
        <button :aria-pressed="tab === 'videos'" @click="tab = 'videos'">New videos</button>
        <button :aria-pressed="tab === 'channels'" @click="tab = 'channels'">Channels ({{ subs.channels.length }})</button>
      </div>
      <button :disabled="subs.status?.checking" @click="check">Check now</button>
      <label v-if="tab === 'videos'" class="check">
        <input type="checkbox" :checked="store.settings?.feedShorts" @change="setShorts" />Show Shorts
      </label>
      <span class="meta" role="status">{{ summary }}<template v-if="failed">. {{ count(failed, 'channel') }} could not be checked, see Channels</template></span>
    </div>
    <template v-if="tab === 'videos'">
      <div class="grid">
        <VideoCard v-for="video in subs.feed" :key="video.id" :video="video" :published="video.published" />
      </div>
      <button v-if="subs.feed.length >= subs.limit" class="more" @click="act(showMoreFeed)">Show more</button>
    </template>
    <ul v-else class="channels">
      <li v-for="channel in subs.channels" :key="channel.id">
        <button class="link" @click="openChannel(channel.id, channel.name)">{{ channel.name }}</button>
        <span v-if="channel.auto" class="meta">Auto-download on</span>
        <span v-if="channel.error" class="error">{{ channel.error }}</span>
      </li>
    </ul>
  </template>
</template>
