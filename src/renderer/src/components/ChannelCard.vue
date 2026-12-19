<script setup lang="ts">
import { computed } from 'vue'
import type { ChannelSummary } from '../../../shared/types'
import { compact } from '../format'
import { openChannel } from '../store'
import SubscribeButton from './SubscribeButton.vue'

const props = defineProps<{ channel: ChannelSummary }>()
const facts = computed(() =>
  [props.channel.handle, props.channel.subscribers !== null && `${compact(props.channel.subscribers)} subscribers`].filter(Boolean).join(' · '))
</script>

<template>
  <li>
    <button class="picture" :aria-label="channel.name" @click="openChannel(channel.id, channel.name)">
      <img v-if="channel.picture" :src="channel.picture" alt="" loading="lazy" />
      <span v-else>{{ channel.name.slice(0, 1) }}</span>
    </button>
    <div class="about">
      <button class="link" @click="openChannel(channel.id, channel.name)">{{ channel.name }}</button>
      <p class="meta">{{ facts }}</p>
      <p v-if="channel.description" class="meta line">{{ channel.description }}</p>
    </div>
    <SubscribeButton :id="channel.id" :name="channel.name" />
  </li>
</template>
