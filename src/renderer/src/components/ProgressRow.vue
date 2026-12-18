<script setup lang="ts">
import type { DownloadState } from '../../../shared/types'
import { clock, status } from '../format'
import { store } from '../store'

defineProps<{ item: DownloadState }>()
</script>

<template>
  <div class="progress">
    <div v-if="item.status !== 'error'" class="bar" :class="{ busy: item.status === 'processing' || (item.status === 'downloading' && item.progress === null) }"
      role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100"
      :aria-valuenow="item.progress === null ? undefined : Math.floor(item.progress * 100)">
      <div :style="{ width: `${(item.progress ?? 0) * 100}%` }"></div>
    </div>
    <p :class="item.status === 'error' ? 'error' : 'meta'">{{ status(item, store.connection?.blocked ?? false) }}</p>
    <p v-if="item.status === 'error' && item.retryAt" class="meta">SourceTube tries again by itself at about {{ clock(item.retryAt) }}.</p>
  </div>
</template>
