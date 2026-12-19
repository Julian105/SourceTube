<script setup lang="ts">
import { computed, ref } from 'vue'
import type { VideoSummary } from '../../../shared/types'
import { errorText, plain, store } from '../store'

const props = defineProps<{ video: VideoSummary }>()
const name = ref('')
const problem = ref('')
const inside = computed(() => store.playlists.filter((list) => list.videoIds.includes(props.video.id)))

async function act(action: () => Promise<unknown>): Promise<void> {
  problem.value = ''
  try {
    await action()
  } catch (error) {
    problem.value = errorText(error)
  }
}
const add = (id: number): Promise<void> => window.api.addToPlaylist(id, plain(props.video))
const toggle = (id: number, wanted: boolean): Promise<void> =>
  act(() => (wanted ? add(id) : window.api.removeFromPlaylist(id, props.video.id)))
const create = (): Promise<void> => act(async () => {
  await add(await window.api.createPlaylist(name.value))
  name.value = ''
})
</script>

<template>
  <details class="override save-to">
    <summary>Save to playlist<span v-if="inside.length" class="meta">: in {{ inside.map((list) => list.name).join(', ') }}</span></summary>
    <label v-for="list in store.playlists" :key="list.id" class="check tight">
      <input type="checkbox" :checked="inside.includes(list)" @change="toggle(list.id, ($event.target as HTMLInputElement).checked)" />{{ list.name }}
    </label>
    <form class="folder" @submit.prevent="create">
      <input v-model="name" class="text" type="text" maxlength="80" aria-label="Name of the new playlist" placeholder="New playlist" />
      <button :disabled="!name.trim()">Create</button>
    </form>
    <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  </details>
</template>
