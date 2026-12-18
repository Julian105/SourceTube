<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { Post } from '../../../shared/types'
import { errorText } from '../store'
import VideoCard from './VideoCard.vue'

const props = defineProps<{ channel: string }>()
const posts = ref<Post[]>([])
const next = ref<string | null>(null)
const loading = ref(false)
const problem = ref('')

async function load(): Promise<void> {
  loading.value = true
  problem.value = ''
  try {
    const page = await window.api.posts(props.channel, next.value)
    const known = new Set(posts.value.map((post) => post.id))
    posts.value.push(...page.posts.filter((post) => !known.has(post.id)))
    next.value = page.next
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<template>
  <ul class="posts">
    <li v-for="post in posts" :key="post.id">
      <p class="meta"><strong>{{ post.author }}</strong> {{ post.time }}</p>
      <p v-if="post.text" class="words">{{ post.text }}</p>
      <div v-if="post.pictures.length" class="pictures" :class="{ several: post.pictures.length > 1 }">
        <img v-for="url in post.pictures" :key="url" :src="url" alt="Picture in this post" loading="lazy" />
      </div>
      <VideoCard v-if="post.video" :video="post.video" />
      <p v-if="post.playlist" class="meta">Playlist: {{ post.playlist }}</p>
      <template v-if="post.poll">
        <ul class="poll"><li v-for="choice in post.poll.choices" :key="choice">{{ choice }}</li></ul>
        <p class="meta">Poll, {{ post.poll.votes }}</p>
      </template>
      <p v-if="post.likes" class="meta">{{ post.likes }} {{ post.likes === '1' ? 'like' : 'likes' }}</p>
    </li>
  </ul>
  <p v-if="loading" class="meta" role="status">Loading…</p>
  <template v-else-if="problem">
    <p class="error" role="alert">{{ problem }}</p>
    <button @click="load">Try again</button>
  </template>
  <p v-else-if="!posts.length" class="meta">This channel has no community posts.</p>
  <button v-else-if="next" class="more" @click="load">Show more</button>
</template>
