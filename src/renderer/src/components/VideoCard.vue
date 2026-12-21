<script setup lang="ts">
import { computed } from 'vue'
import type { VideoSummary } from '../../../shared/types'
import { ago, bytes, duration, views } from '../format'
import { deletion } from '../deletion'
import { channelById, menu, openElsewhere, openVideo, starting, store } from '../store'
import { useVideo } from '../useVideo'
import { pictureFor } from '../videoSize'
import ChannelLink from './ChannelLink.vue'

const props = defineProps<{
  video: VideoSummary
  /** Every video in the library is downloaded, so saying so is noise. */
  inLibrary?: boolean
  /** On the channel's own page, a link to it leads nowhere. */
  onChannelPage?: boolean
  /** From the history, for videos that may no longer be on disk. */
  seen?: { position: number; watched: boolean }
}>()
const { saved, current } = useVideo(() => props.video.id)
const progress = computed(() => props.seen ?? saved.value)
const share = computed(() =>
  progress.value?.position && props.video.duration ? Math.min(1, progress.value.position / props.video.duration) : 0)
const details = computed(() =>
  [
    saved.value && !props.video.published ? bytes(saved.value.fileSize) : views(props.video.viewCount),
    props.video.published && ago(props.video.published)
  ].filter(Boolean).join(' · ')
)
const badge = computed(() => {
  if (current.value?.status === 'error') return 'Failed'
  if (current.value?.status === 'paused') return 'Paused'
  if (current.value) return current.value.progress === null ? 'Waiting' : `${Math.floor(current.value.progress * 100)}%`
  if (starting.has(props.video.id)) return 'Starting'
  if (progress.value?.watched) return 'Watched'
  return saved.value && !props.inLibrary ? 'Downloaded' : ''
})
/** Only for files that are on disk. */
const deleting = computed(() => saved.value && store.settings && deletion(
  saved.value, store.settings, channelById.value.get(saved.value.channelId ?? '') ?? null,
  store.playlists.filter((list) => list.videoIds.includes(props.video.id)).map((list) => list.name)
))
</script>

<template>
  <!-- A click anywhere opens the video; the button inside makes that work from the keyboard too. -->
  <div class="card" @click="openVideo(video)" @auxclick="openElsewhere($event, video)" @contextmenu.prevent="menu.open = { video, x: $event.clientX, y: $event.clientY }">
    <button class="open">
      <span class="thumb">
        <img :src="pictureFor(video.thumbnail, store.settings?.videoSize ?? 220)" alt="" loading="lazy" />
        <span v-if="badge" class="state">{{ badge }}</span>
        <span v-if="video.live" class="time live">Live</span>
        <span v-else-if="video.duration !== null" class="time">{{ duration(video.duration) }}</span>
        <span v-if="deleting" class="deleting" :title="deleting.reason">{{ deleting.label }}</span>
        <span v-if="share" class="seen" :style="{ width: `${share * 100}%` }"></span>
      </span>
      <span class="title">{{ video.title }}</span>
    </button>
    <span v-if="onChannelPage" class="meta">{{ video.channel }}</span>
    <ChannelLink v-else :video="video" />
    <span class="meta">{{ details }}</span>
  </div>
</template>
