<script setup lang="ts">
import { ref } from 'vue'
import type { DownloadState } from '../../../shared/types'
import { errorText } from '../store'

const props = defineProps<{ item: DownloadState }>()
const problem = ref('')

async function act(name: 'pauseDownload' | 'resumeDownload' | 'cancelDownload'): Promise<void> {
  problem.value = ''
  try {
    await window.api[name](props.item.video.id)
  } catch (error) {
    problem.value = errorText(error)
  }
}
</script>

<template>
  <div class="buttons">
    <button v-if="item.status === 'queued' || item.status === 'downloading'" @click="act('pauseDownload')">Pause</button>
    <button v-else-if="item.status === 'paused'" @click="act('resumeDownload')">Resume</button>
    <button v-else-if="item.status === 'error'" @click="act('resumeDownload')">Try again</button>
    <button @click="act('cancelDownload')">{{ item.status === 'error' ? 'Remove' : 'Cancel' }}</button>
    <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  </div>
</template>
