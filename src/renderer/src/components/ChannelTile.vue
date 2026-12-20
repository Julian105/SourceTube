<script setup lang="ts">
import type { Subscription } from '../../../shared/types'
import { openChannel, subs } from '../store'

defineProps<{ channel: Subscription }>()
</script>

<template>
  <li>
    <button class="tile" @click="openChannel(channel.id, channel.name)">
      <img v-if="subs.pictures[channel.id]" :src="subs.pictures[channel.id]" alt="" loading="lazy" />
      <span v-else class="letter" aria-hidden="true">{{ [...channel.name][0] }}</span>
      <span class="title">{{ channel.name }}</span>
    </button>
    <span v-if="channel.groups.length" class="meta">{{ channel.groups.join(', ') }}</span>
    <span v-if="channel.auto" class="meta">Auto-download on</span>
    <span v-if="channel.error" class="error">{{ channel.error }}</span>
  </li>
</template>
