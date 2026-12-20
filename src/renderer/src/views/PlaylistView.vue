<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { PlaylistPage } from '../../../shared/types'
import ChannelLink from '../components/ChannelLink.vue'
import PickVideos from '../components/PickVideos.vue'
import { count } from '../format'
import { errorText, showName } from '../store'

const props = defineProps<{ id: string }>()
const info = ref<PlaylistPage | null>(null)
const videos = ref<PlaylistPage['videos']>([])
const page = ref(0)
const loading = ref(false)
const problem = ref('')
const facts = computed(() => info.value?.total ? count(info.value.total, 'video') : '')

watch(() => info.value?.title, showName)

async function load(): Promise<void> {
  loading.value = true
  problem.value = ''
  try {
    const found = await window.api.playlist(props.id, page.value + 1)
    const known = new Set(videos.value.map((video) => video.id))
    videos.value.push(...found.videos.filter((video) => !known.has(video.id)))
    info.value = found
    page.value++
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<template>
  <h1>{{ info?.title ?? 'Playlist' }}</h1>
  <p v-if="info" class="channel"><ChannelLink v-if="info.channelId" :video="{ ...videos[0]!, channel: info.channel, channelId: info.channelId }" /></p>
  <p v-if="facts" class="meta">{{ facts }}</p>
  <PickVideos v-if="videos.length" :videos="videos" />
  <p v-if="loading" class="meta" role="status">Loading…</p>
  <template v-else-if="problem">
    <p class="error" role="alert">{{ problem }}</p>
    <button @click="load">Try again</button>
  </template>
  <p v-else-if="!videos.length" class="meta">There are no videos here that can be watched.</p>
  <button v-else-if="info?.more" class="more" @click="load">Show more</button>
</template>
