<script setup lang="ts">
import { computed } from 'vue'
import type { VideoSummary } from '../../../shared/types'
import { ago, bytes, duration, views } from '../format'
import { openVideo } from '../store'
import { useVideo } from '../useVideo'

const props = defineProps<{
  video: VideoSummary
  /** Every video in the library is downloaded, so saying so is noise. */
  inLibrary?: boolean
  published?: number
  /** From the history, for videos that may no longer be on disk. */
  seen?: { position: number; watched: boolean }
}>()
const { saved, current } = useVideo(() => props.video.id)
const progress = computed(() => props.seen ?? saved.value)
const share = computed(() =>
  progress.value?.position && props.video.duration ? Math.min(1, progress.value.position / props.video.duration) : 0)
const details = computed(() =>
  [
    saved.value && !props.published ? bytes(saved.value.fileSize) : views(props.video.viewCount),
    props.published && ago(props.published)
  ].filter(Boolean).join(' · ')
)
const badge = computed(() => {
  if (current.value?.status === 'error') return 'Failed'
  if (current.value?.status === 'paused') return 'Paused'
  if (current.value) return current.value.progress === null ? 'Waiting' : `${Math.floor(current.value.progress * 100)}%`
  if (progress.value?.watched) return 'Watched'
  return saved.value && !props.inLibrary ? 'Downloaded' : ''
})
</script>

<template>
  <button class="card" @click="openVideo(video)">
    <span class="thumb">
      <img :src="video.thumbnail" alt="" loading="lazy" />
      <span v-if="badge" class="state">{{ badge }}</span>
      <span v-if="video.live" class="time live">Live</span>
      <span v-else-if="video.duration !== null" class="time">{{ duration(video.duration) }}</span>
      <span v-if="share" class="seen" :style="{ width: `${share * 100}%` }"></span>
    </span>
    <span class="title">{{ video.title }}</span>
    <span class="meta">{{ video.channel }}</span>
    <span class="meta">{{ details }}</span>
  </button>
</template>
