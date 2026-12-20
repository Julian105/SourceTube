<script setup lang="ts">
import { computed } from 'vue'
import { saveSettings, store } from '../store'
import { nextSize } from '../videoSize'

const smaller = computed(() => store.settings && nextSize(store.settings.videoSize, -1))
const larger = computed(() => store.settings && nextSize(store.settings.videoSize, 1))
</script>

<template>
  <button class="icon" aria-label="Smaller videos" title="Smaller videos" :disabled="!smaller" @click="smaller && saveSettings({ videoSize: smaller })">
    <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4M8 11h6" /></svg>
  </button>
  <button class="icon" aria-label="Larger videos" title="Larger videos" :disabled="!larger" @click="larger && saveSettings({ videoSize: larger })">
    <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4M8 11h6M11 8v6" /></svg>
  </button>
</template>
