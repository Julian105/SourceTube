<script setup lang="ts">
import { computed, ref } from 'vue'
import { bytes, count } from '../format'
import { errorText, store } from '../store'

const problem = ref('')
/** Folders other than the download folder that hold videos. */
const others = computed(() => {
  const folders = new Map<string, { videos: number; size: number }>()
  for (const video of store.library) {
    const folder = video.filePath.slice(0, video.filePath.lastIndexOf('/')) || '/'
    if (video.missing || folder === store.settings?.folder) continue
    const entry = folders.get(folder) ?? { videos: 0, size: 0 }
    folders.set(folder, { videos: entry.videos + 1, size: entry.size + video.fileSize })
  }
  return [...folders].map(([folder, entry]) => ({ folder, ...entry }))
})

async function run(action: () => Promise<void>): Promise<void> {
  problem.value = ''
  try {
    await action()
  } catch (error) {
    problem.value = errorText(error)
  }
}
const move = (folder: string): Promise<void> => run(() => window.api.moveVideos(folder))
const stop = (): Promise<void> => run(() => window.api.stopMoving())
</script>

<template>
  <div v-if="store.move?.running" class="move" role="status">
    <p>Moving videos: {{ store.move.done }} of {{ store.move.total }} done</p>
    <button @click="stop">Stop after this one</button>
  </div>
  <div v-for="item in others" v-else :key="item.folder" class="move">
    <p>{{ count(item.videos, 'video') }} ({{ bytes(item.size) }}) in another folder: <code>{{ item.folder }}</code></p>
    <button @click="move(item.folder)">Move to download folder</button>
  </div>
  <p v-if="problem || store.move?.error" class="error" role="alert">{{ problem || store.move?.error }}</p>
</template>
