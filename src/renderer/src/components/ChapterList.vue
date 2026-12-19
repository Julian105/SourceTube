<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Chapter } from '../../../shared/types'
import { duration } from '../format'
import { currentChapter } from '../playback'

const props = defineProps<{ id: string; time: number }>()
const emit = defineEmits<{ jump: [seconds: number] }>()
const chapters = ref<Chapter[]>([])
const current = computed(() => currentChapter(chapters.value, props.time))
// Not every file has chapters, and the video plays without them.
onMounted(async () => (chapters.value = await window.api.chapters(props.id).catch(() => [])))
</script>

<template>
  <details v-if="chapters.length" class="chapters">
    <summary>Chapters<span v-if="current >= 0" class="meta">: {{ chapters[current]!.title }}</span></summary>
    <ol>
      <li v-for="(chapter, i) in chapters" :key="i">
        <button :aria-current="i === current ? 'true' : undefined" @click="emit('jump', chapter.start)">
          <span class="meta">{{ duration(chapter.start) }}</span>{{ chapter.title }}
        </button>
      </li>
    </ol>
  </details>
</template>
