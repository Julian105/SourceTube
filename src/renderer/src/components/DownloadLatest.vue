<script setup lang="ts">
import { ref } from 'vue'
import { LATEST_COUNTS } from '../../../shared/types'
import { count } from '../format'
import { errorText } from '../store'

const props = defineProps<{ channel: string }>()
const amount = ref(LATEST_COUNTS[0]!)
const busy = ref(false)
const result = ref('')
const problem = ref('')

async function run(): Promise<void> {
  busy.value = true
  result.value = ''
  problem.value = ''
  try {
    const { added, known } = await window.api.downloadLatest(props.channel, amount.value)
    result.value = [
      added && `${count(added, 'video')} added to your downloads.`,
      known && `${count(known, 'video')} already there.`,
      !added && !known && 'No matching videos found.'
    ].filter(Boolean).join(' ')
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="tools latest">
    <label>Download the latest
      <select v-model="amount">
        <option v-for="n in LATEST_COUNTS" :key="n" :value="n">{{ count(n, 'video') }}</option>
      </select>
    </label>
    <button :disabled="busy" @click="run">{{ busy ? 'Adding…' : 'Download' }}</button>
    <span v-if="result" class="meta" role="status">{{ result }}</span>
    <span v-if="problem" class="error" role="alert">{{ problem }}</span>
  </div>
</template>
