<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { LibraryVideo } from '../../../shared/types'
import { refreshLibrary } from '../store'

const SAVE_EVERY = 5

const props = defineProps<{ video: LibraryVideo }>()
const emit = defineEmits<{ error: [] }>()
const player = ref<HTMLVideoElement | null>(null)
const { id, position } = props.video
let savedAt = position

function resume(): void {
  if (player.value && position > 3) player.value.currentTime = position
}

async function save(): Promise<void> {
  const video = player.value
  if (!video || !(video.duration > 0) || video.currentTime < 1) return
  savedAt = video.currentTime
  await window.api.saveProgress(id, video.currentTime, video.duration).catch(() => {})
}
const onTime = (): void => {
  if (player.value && Math.abs(player.value.currentTime - savedAt) >= SAVE_EVERY) void save()
}
const onClose = (): void => void save()

onMounted(() => {
  window.addEventListener('beforeunload', onClose)
  void window.api.setPlaying(id, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onClose)
  void window.api.setPlaying(id, false)
  void save().then(refreshLibrary)
})
</script>

<template>
  <video ref="player" :src="`media://video/${id}`" :poster="video.thumbnail" controls autoplay
    @loadedmetadata="resume" @timeupdate="onTime" @pause="save" @ended="save" @error="emit('error')"></video>
</template>
