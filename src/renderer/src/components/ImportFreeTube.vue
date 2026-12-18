<script setup lang="ts">
import { ref } from 'vue'
import { count } from '../format'
import { errorText } from '../store'

const result = ref('')
const problem = ref('')
const busy = ref(false)

async function run(): Promise<void> {
  busy.value = true
  result.value = ''
  problem.value = ''
  try {
    const found = await window.api.importFreeTube()
    if (found) {
      result.value = `${count(found.added, 'channel')} added${found.known ? `, ${found.known} already subscribed` : ''}.`
    }
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button :disabled="busy" @click="run">Import from FreeTube</button>
  <p v-if="result" role="status">{{ result }}</p>
  <p v-if="problem" class="error" role="alert">{{ problem }}</p>
</template>
