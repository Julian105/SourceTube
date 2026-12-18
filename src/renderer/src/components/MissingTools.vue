<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { ToolCheck } from '../../../shared/types'

const check = ref<ToolCheck | null>(null)
const stillMissing = ref(false)

async function look(): Promise<void> {
  check.value = await window.api.checkTools()
}
async function again(): Promise<void> {
  await look()
  stillMissing.value = Boolean(check.value?.missing.length)
}
onMounted(look)
</script>

<template>
  <div v-if="check?.missing.length" class="notice tools-missing" role="alert">
    <p><strong>SourceTube needs {{ check.missing.join(' and ') }}, which {{ check.missing.length > 1 ? 'are' : 'is' }} not installed.</strong></p>
    <p>yt-dlp and ffmpeg are separate programs that have to be installed on your system. Without them, SourceTube cannot search or download.</p>
    <p v-if="check.install">You can install them in a terminal with <code>{{ check.install }}</code></p>
    <p v-else>Install them with your system's package manager.</p>
    <button @click="again">Check again</button>
    <span v-if="stillMissing" class="meta" role="status"> Still not found.</span>
  </div>
</template>
