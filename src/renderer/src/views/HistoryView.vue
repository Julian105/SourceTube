<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { HistoryEntry } from '../../../shared/types'
import ConfirmButton from '../components/ConfirmButton.vue'
import VideoCard from '../components/VideoCard.vue'
import { errorText, refreshLibrary } from '../store'

const entries = ref<HistoryEntry[] | null>(null)
const problem = ref('')

const days = computed(() => {
  const groups = new Map<string, HistoryEntry[]>()
  for (const entry of entries.value ?? []) {
    const day = new Date(entry.watchedAt).toLocaleDateString('en', { dateStyle: 'full' })
    groups.set(day, [...(groups.get(day) ?? []), entry])
  }
  return groups
})

async function load(): Promise<void> {
  try {
    entries.value = await window.api.history()
  } catch (error) {
    problem.value = errorText(error)
  }
}
async function change(action: () => Promise<void>): Promise<void> {
  problem.value = ''
  try {
    await action()
    await Promise.all([load(), refreshLibrary()]) // The library shows positions too.
  } catch (error) {
    problem.value = errorText(error)
  }
}
const clear = (): Promise<void> => change(() => window.api.clearHistory())
const remove = (id: string): Promise<void> => change(() => window.api.removeFromHistory(id))
onMounted(load)
</script>

<template>
  <h1>History</h1>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  <p v-if="entries && !entries.length" class="meta">Videos you watch appear here, even after you delete the file.</p>
  <template v-else-if="entries">
    <div class="tools">
      <ConfirmButton label="Clear history" question="Forget everything you watched, including where you stopped?" confirm="Clear"
        @confirm="clear" />
    </div>
    <section v-for="[day, list] in days" :key="day" class="day">
      <h2>{{ day }}</h2>
      <div class="grid">
        <div v-for="entry in list" :key="entry.video.id" class="item">
          <VideoCard :video="entry.video" :seen="entry" />
          <button @click="remove(entry.video.id)">Remove</button>
        </div>
      </div>
    </section>
  </template>
</template>
