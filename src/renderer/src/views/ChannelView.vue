<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { ChannelPage, ChannelTab } from '../../../shared/types'
import ChannelSettings from '../components/ChannelSettings.vue'
import SubscribeButton from '../components/SubscribeButton.vue'
import VideoCard from '../components/VideoCard.vue'
import { channelById, errorText } from '../store'

const TABS: [ChannelTab, string][] = [['videos', 'Videos'], ['shorts', 'Shorts'], ['streams', 'Live']]

const props = defineProps<{ channel: string; title: string }>()
const tab = ref<ChannelTab>('videos')
const info = ref<Pick<ChannelPage, 'id' | 'name' | 'description'>>({
  id: props.channel.startsWith('@') ? '' : props.channel, name: props.title, description: ''
})
const videos = ref<ChannelPage['videos']>([])
const page = ref(0)
const more = ref(false)
const loading = ref(false)
const problem = ref('')
let request = 0

const subscription = computed(() => channelById.value.get(info.value.id) ?? null)

async function load(): Promise<void> {
  const number = ++request
  loading.value = true
  problem.value = ''
  try {
    const found = await window.api.channel(props.channel, tab.value, page.value + 1)
    if (number !== request) return // Another tab was chosen meanwhile.
    info.value = {
      id: found.id || info.value.id,
      name: found.name || info.value.name,
      description: found.description || info.value.description
    }
    const known = new Set(videos.value.map((video) => video.id))
    videos.value.push(...found.videos.filter((video) => !known.has(video.id)))
    page.value++
    more.value = found.more
  } catch (error) {
    if (number === request) problem.value = errorText(error)
  } finally {
    if (number === request) loading.value = false
  }
}
function choose(next: ChannelTab): void {
  tab.value = next
  videos.value = []
  page.value = 0
  more.value = false
  void load()
}
onMounted(load)
</script>

<template>
  <header class="channel-head">
    <h1>{{ info.name || subscription?.name || channel }}</h1>
    <SubscribeButton v-if="info.id" :id="info.id" :name="info.name || subscription?.name || ''" />
  </header>
  <ChannelSettings v-if="subscription" :channel="subscription" />
  <details v-if="info.description" class="override">
    <summary>About this channel</summary>
    <p class="description">{{ info.description }}</p>
  </details>
  <div class="tools tabs" role="group" aria-label="Show">
    <button v-for="[key, label] in TABS" :key="key" :aria-pressed="tab === key" @click="choose(key)">{{ label }}</button>
  </div>
  <div class="grid">
    <VideoCard v-for="video in videos" :key="video.id" :video="video" />
  </div>
  <p v-if="loading" class="meta" role="status">Loading…</p>
  <template v-else-if="problem">
    <p class="error" role="alert">{{ problem }}</p>
    <button @click="load">Try again</button>
  </template>
  <p v-else-if="!videos.length" class="meta">Nothing here.</p>
  <button v-else-if="more" class="more" @click="load">Show more</button>
</template>
