<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import type { VideoSummary } from '../../../shared/types'
import { errorText, openChannel } from '../store'

const props = defineProps<{ video: VideoSummary }>()
const busy = ref(false)
const problem = ref('')
let gone = false

async function open(): Promise<void> {
  if (busy.value) return
  const { id, channel, channelId } = props.video
  if (channelId) return openChannel(channelId, channel)
  // Saved before channels were supported, so ask YouTube who it is from.
  busy.value = true
  problem.value = ''
  try {
    const found = await window.api.details(id)
    if (!found.channelId) throw new Error('YouTube did not name the channel.')
    if (!gone) openChannel(found.channelId, found.channel)
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = false
  }
}
onBeforeUnmount(() => (gone = true)) // You went elsewhere while it was looking.
</script>

<template>
  <button v-if="video.channel" class="link by" :aria-busy="busy" @click.stop="open">{{ video.channel }}{{ busy ? '…' : '' }}</button>
  <span v-if="problem" class="error" role="alert">{{ problem }}</span>
</template>
