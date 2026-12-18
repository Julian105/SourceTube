<script setup lang="ts">
import { computed } from 'vue'
import ProgressRow from '../components/ProgressRow.vue'
import VideoCard from '../components/VideoCard.vue'
import { openVideo, store } from '../store'

const finished = computed(() => store.library.filter((video) => !video.missing))
const missing = computed(() => store.library.length - finished.value.length)
const cancel = (id: string): Promise<void> => window.api.cancelDownload(id)
</script>

<template>
  <h1>Downloads</h1>
  <ul v-if="store.downloads.length" class="queue">
    <li v-for="item in store.downloads" :key="item.video.id">
      <img :src="item.video.thumbnail" alt="" />
      <div>
        <button class="link" @click="openVideo(item.video)">{{ item.video.title || item.video.id }}</button>
        <ProgressRow :item="item" />
      </div>
      <button @click="cancel(item.video.id)">{{ item.status === 'error' ? 'Dismiss' : 'Cancel' }}</button>
    </li>
  </ul>
  <p v-if="!store.library.length && !store.downloads.length" class="meta">Nothing here yet. Search for a video and download it.</p>
  <div class="grid">
    <VideoCard v-for="video in finished" :key="video.id" :video="video" />
  </div>
  <p v-if="missing" class="meta">
    {{ missing }} downloaded {{ missing === 1 ? 'video is' : 'videos are' }} hidden because the file was moved or deleted, or its drive is not connected.
  </p>
</template>
