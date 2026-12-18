<script setup lang="ts">
import { computed } from 'vue'
import { connectionLabels } from '../labels'
import { go, store } from '../store'

const state = computed(() => {
  const status = store.connection
  if (!status) return null
  if (status.blocked) return { kind: 'down', text: 'Blocked' }
  if (!status.up) return { kind: 'down', text: 'Down, using direct' }
  return { kind: status.mode === 'direct' ? 'plain' : 'up', text: status.mode === 'direct' ? 'No VPN or Tor' : 'Connected' }
})
</script>

<template>
  <button v-if="store.connection && state" class="connection" :title="store.connection.message ?? undefined" @click="go({ name: 'settings' })">
    <svg viewBox="0 0 24 24" :class="state.kind"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /></svg>
    <span>{{ connectionLabels[store.connection.mode] }}<small>{{ state.text }}</small></span>
  </button>
</template>
