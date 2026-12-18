<script setup lang="ts">
import VideoCard from '../components/VideoCard.vue'
import { loadMore, search } from '../store'
</script>

<template>
  <div v-if="!search.query" class="empty">
    <h1>Find something to watch</h1>
    <p>Search above or paste a YouTube link. Videos are downloaded first, then played from your disk.</p>
  </div>
  <template v-else>
    <h1>Results for “{{ search.query }}”</h1>
    <div class="grid">
      <VideoCard v-for="video in search.results" :key="video.id" :video="video" />
    </div>
    <p v-if="search.loading" class="meta" role="status">Searching…</p>
    <template v-else-if="search.error">
      <p class="error" role="alert">{{ search.error }}</p>
      <button @click="loadMore">Try again</button>
    </template>
    <p v-else-if="!search.results.length">No videos found. Try different words.</p>
    <button v-else-if="search.more" class="more" @click="loadMore">Show more</button>
  </template>
</template>
