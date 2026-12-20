<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { VideoSummary } from '../../../shared/types'
import ConfirmButton from '../components/ConfirmButton.vue'
import PickVideos from '../components/PickVideos.vue'
import { errorText, showName, store } from '../store'

const WATCH_LATER = 1
const chosen = ref(WATCH_LATER)
const videos = ref<VideoSummary[]>([])
const newName = ref('')
const problem = ref('')
const list = computed(() => store.playlists.find(({ id }) => id === chosen.value) ?? null)

watch(() => list.value?.name, showName, { immediate: true })

async function act(action: () => Promise<unknown>): Promise<void> {
  problem.value = ''
  try {
    await action()
  } catch (error) {
    problem.value = errorText(error)
  }
}
watch([chosen, () => store.playlists], () => act(async () => {
  const id = chosen.value
  const found = await window.api.playlistVideos(id)
  if (id === chosen.value) videos.value = found
}), { immediate: true })

const create = (): Promise<void> => act(async () => {
  chosen.value = await window.api.createPlaylist(newName.value)
  newName.value = ''
})
const rename = (event: Event): Promise<void> => act(() => window.api.renamePlaylist(chosen.value, (event.target as HTMLInputElement).value))
const remove = (): Promise<void> => act(async () => {
  await window.api.deletePlaylist(chosen.value)
  chosen.value = WATCH_LATER
})
const take = (id: string): Promise<void> => act(() => window.api.removeFromPlaylist(chosen.value, id))
</script>

<template>
  <h1>Playlists</h1>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  <div class="tools">
    <select v-model="chosen" aria-label="Playlist">
      <option v-for="{ id, name, videoIds } in store.playlists" :key="id" :value="id">{{ name }} ({{ videoIds.length }})</option>
    </select>
    <form class="folder" @submit.prevent="create">
      <input v-model="newName" class="text" type="text" maxlength="80" aria-label="Name of the new playlist" placeholder="New playlist" />
      <button :disabled="!newName.trim()">Create</button>
    </form>
  </div>
  <div v-if="list && list.id !== WATCH_LATER" :key="list.id" class="tools">
    <input class="text" type="text" maxlength="80" aria-label="Rename this playlist" :value="list.name" @change="rename" />
    <ConfirmButton label="Delete playlist" question="Delete this playlist? Downloaded videos stay." confirm="Delete" @confirm="remove" />
  </div>
  <PickVideos v-if="videos.length" :key="chosen" :videos="videos">
    <template #default="{ video }"><button @click="take(video.id)">Remove from playlist</button></template>
  </PickVideos>
  <p v-else class="meta">This playlist is empty. Open a video and choose “Save to playlist”.</p>
  <p class="meta">Videos in a playlist are never deleted automatically. For a single video, you can also right-click it and choose “Never delete automatically”.</p>
</template>
