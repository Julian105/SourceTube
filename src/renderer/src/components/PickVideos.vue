<script setup lang="ts">
import { computed, ref } from 'vue'
import type { VideoSummary } from '../../../shared/types'
import { count } from '../format'
import { downloadAll, downloadable, errorText } from '../store'
import VideoCard from './VideoCard.vue'

const props = defineProps<{ videos: VideoSummary[] }>()
const picked = ref(new Set<string>())
const problem = ref('')
const all = computed(() => downloadable(props.videos))
const wanted = computed(() => (picked.value.size ? all.value.filter((video) => picked.value.has(video.id)) : all.value))
const label = computed(() => {
  if (!wanted.value.length) return 'Nothing left to download'
  return picked.value.size ? `Download ${count(wanted.value.length, 'selected video')}` : `Download ${count(wanted.value.length, 'video')}`
})

function toggle(id: string): void {
  if (!picked.value.delete(id)) picked.value.add(id)
}
async function start(): Promise<void> {
  problem.value = ''
  try {
    await downloadAll(wanted.value)
    picked.value.clear()
  } catch (error) {
    problem.value = errorText(error)
  }
}
</script>

<template>
  <div class="tools">
    <button class="primary" :disabled="!wanted.length" @click="start">
      {{ label }}
    </button>
    <button v-if="picked.size" @click="picked.clear()">Clear selection</button>
    <span v-else-if="all.length" class="meta">Or select only some of them.</span>
  </div>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  <div class="grid">
    <div v-for="video in videos" :key="video.id" class="item">
      <VideoCard :video="video" />
      <label v-if="all.includes(video)" class="check tight">
        <input type="checkbox" :checked="picked.has(video.id)" :aria-label="`Select ${video.title}`" @change="toggle(video.id)" />Select
      </label>
      <slot :video="video" />
    </div>
  </div>
</template>
