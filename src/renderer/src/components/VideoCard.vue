<script setup lang="ts">
import { computed } from 'vue'
import type { VideoSummary } from '../../../shared/types'
import { bytes, duration, views } from '../format'
import { openVideo } from '../store'
import { useVideo } from '../useVideo'

const props = defineProps<{ video: VideoSummary }>()
const { saved, current } = useVideo(() => props.video.id)
const badge = computed(() => {
  if (current.value?.status === 'error') return 'Failed'
  if (current.value?.status === 'paused') return 'Paused'
  if (current.value) return current.value.progress === null ? 'Waiting' : `${Math.floor(current.value.progress * 100)}%`
  return saved.value ? 'Downloaded' : ''
})
</script>

<template>
  <button class="card" @click="openVideo(video)">
    <span class="thumb">
      <img :src="video.thumbnail" alt="" loading="lazy" />
      <span v-if="badge" class="state">{{ badge }}</span>
      <span v-if="video.live" class="time live">Live</span>
      <span v-else-if="video.duration !== null" class="time">{{ duration(video.duration) }}</span>
    </span>
    <span class="title">{{ video.title }}</span>
    <span class="meta">{{ video.channel }}</span>
    <span class="meta">{{ saved ? bytes(saved.fileSize) : views(video.viewCount) }}</span>
  </button>
</template>
