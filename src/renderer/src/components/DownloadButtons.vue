<script setup lang="ts">
import { ref } from 'vue'
import type { DownloadState } from '../../../shared/types'
import { errorText } from '../store'
import { queueActions, type QueueAction } from '../videoMenu'

const props = defineProps<{ item: DownloadState }>()
const problem = ref('')

async function act(name: QueueAction): Promise<void> {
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
    <button v-for="{ label, action } in queueActions(item.status)" :key="action" @click="act(action)">{{ label }}</button>
    <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  </div>
</template>
