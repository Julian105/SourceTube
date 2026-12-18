<script setup lang="ts">
import VideoCard from '../components/VideoCard.vue'
import { loadMore, store } from '../store'
</script>

<template>
  <div v-if="!store.query" class="empty">
    <h1>Find something to watch</h1>
    <p>Search above or paste a YouTube link. Videos are downloaded first, then played from your disk.</p>
  </div>
  <template v-else>
    <h1>Results for “{{ store.query }}”</h1>
    <div class="grid">
      <VideoCard v-for="video in store.results" :key="video.id" :video="video" />
    </div>
    <p v-if="store.searching" class="meta" role="status">Searching…</p>
    <template v-else-if="store.searchError">
      <p class="error" role="alert">{{ store.searchError }}</p>
      <button @click="loadMore">Try again</button>
    </template>
    <p v-else-if="!store.results.length">No videos found. Try different words.</p>
    <button v-else-if="store.moreResults" class="more" @click="loadMore">Show more</button>
  </template>
</template>
