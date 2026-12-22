<script setup lang="ts">
import DownloadButtons from '../components/DownloadButtons.vue'
import ProgressRow from '../components/ProgressRow.vue'
import { duration } from '../format'
import { go, openVideo, store } from '../store'
</script>

<template>
  <h1>Downloads</h1>
  <ul v-if="store.downloads.length" class="queue">
    <li v-for="item in store.downloads" :key="item.video.id">
      <span class="thumb">
        <img :src="item.video.thumbnail" alt="" />
        <span v-if="item.video.duration !== null" class="time">{{ duration(item.video.duration) }}</span>
      </span>
      <div>
        <button class="link" @click="openVideo(item.video)">{{ item.video.title || item.video.id }}</button>
        <ProgressRow :item="item" />
      </div>
      <DownloadButtons :item="item" />
    </li>
  </ul>
  <template v-else>
    <p class="meta">Nothing is downloading. Finished videos are in your library.</p>
    <button @click="go({ name: 'library' })">Open library</button>
  </template>
</template>
