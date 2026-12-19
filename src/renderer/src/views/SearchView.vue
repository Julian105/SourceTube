<script setup lang="ts">
import { ref, watch } from 'vue'
import ChannelCard from '../components/ChannelCard.vue'
import TabBar from '../components/TabBar.vue'
import VideoCard from '../components/VideoCard.vue'
import { channelSearch, loadMore, loadMoreChannels, search, showChannels } from '../store'

type Tab = 'videos' | 'channels'
const TABS: [Tab, string][] = [['videos', 'Videos'], ['channels', 'Channels']]
const tab = ref<Tab>('videos')
function choose(next: Tab): void {
  tab.value = next
  if (next === 'channels') void showChannels()
}
watch(() => search.query, () => (tab.value = 'videos'))
</script>

<template>
  <div v-if="!search.query" class="empty">
    <h1>Find something to watch</h1>
    <p>Search above or paste a YouTube link. Videos are downloaded first, then played from your disk.</p>
  </div>
  <template v-else>
    <h1>Results for “{{ search.query }}”</h1>
    <TabBar :tabs="TABS" :selected="tab" label="Results" @select="choose" />
    <template v-if="tab === 'videos'">
      <div class="grid">
        <VideoCard v-for="video in search.results" :key="video.id" :video="video" />
      </div>
      <p v-if="search.loading" class="meta" role="status">Searching…</p>
      <template v-else-if="search.error">
        <p class="error" role="alert">{{ search.error }}</p>
        <button @click="loadMore">Try again</button>
      </template>
      <p v-else-if="!search.results.length">No videos found. Try different words.</p>
      <button v-else-if="search.more" class="more" @click="loadMore">Show more</button>
    </template>
    <template v-else>
      <ul class="channel-results">
        <ChannelCard v-for="channel in channelSearch.results" :key="channel.id" :channel="channel" />
      </ul>
      <p v-if="channelSearch.loading" class="meta" role="status">Searching…</p>
      <template v-else-if="channelSearch.error">
        <p class="error" role="alert">{{ channelSearch.error }}</p>
        <button @click="loadMoreChannels">Try again</button>
      </template>
      <p v-else-if="!channelSearch.results.length">No channels found. Try different words.</p>
      <button v-else-if="channelSearch.more" class="more" @click="loadMoreChannels">Show more</button>
    </template>
  </template>
</template>
