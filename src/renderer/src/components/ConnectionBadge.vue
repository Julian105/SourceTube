<script setup lang="ts">
import { computed } from 'vue'
import { connectionState } from '../connectionState'
import { connectionLabels } from '../labels'
import { go, store } from '../store'

const state = computed(() => store.connection && connectionState(store.connection))
</script>

<template>
  <button v-if="store.connection && state" class="connection" :title="store.connection.message ?? undefined" @click="go({ name: 'settings' })">
    <svg viewBox="0 0 24 24" :class="state.kind">
      <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
      <path v-if="state.filled" class="filling" d="M12 5.9l4.3 1.85V11c0 3.2-1.9 5.6-4.3 7-2.4-1.4-4.3-3.8-4.3-7V7.75z" />
    </svg>
    <span>{{ connectionLabels[store.connection.mode] }}<small>{{ state.text }}</small></span>
  </button>
</template>
