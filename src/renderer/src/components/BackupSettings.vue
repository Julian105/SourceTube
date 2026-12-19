<script setup lang="ts">
import { ref } from 'vue'
import { count } from '../format'
import { errorText } from '../store'

const message = ref('')
const problem = ref('')

async function act(action: () => Promise<string>): Promise<void> {
  message.value = ''
  problem.value = ''
  try {
    message.value = await action()
  } catch (error) {
    problem.value = errorText(error)
  }
}
const save = (): Promise<void> => act(async () => ((await window.api.saveBackup()) ? 'Backup saved.' : ''))
const load = (): Promise<void> => act(async () => {
  const found = await window.api.loadBackup()
  return found ? `Added ${count(found.channels, 'channel')}, ${count(found.playlists, 'playlist')} and ${count(found.history, 'video')} in the history.` : ''
})
</script>

<template>
  <div class="tools">
    <button @click="save">Save backup</button>
    <button @click="load">Restore backup</button>
  </div>
  <p class="meta">
    Holds your subscriptions, playlists, history and settings, but not the videos. Connection settings, the download folder,
    browser cookies and extra yt-dlp options are left out. Restoring adds to what you have.
  </p>
  <p v-if="message" role="status">{{ message }}</p>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
</template>
