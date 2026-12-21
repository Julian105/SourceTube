<script setup lang="ts">
import { computed } from 'vue'
import type { Subscription } from '../../../shared/types'
import { channelLabel } from '../channelLabel'
import { openChannel, store, subs } from '../store'

const props = defineProps<{ channel: Subscription }>()
const downloading = computed(() => store.settings && channelLabel(props.channel, store.settings))
</script>

<template>
  <li>
    <button class="tile" @click="openChannel(channel.id, channel.name)">
      <span class="picture">
        <img v-if="subs.pictures[channel.id]" :src="subs.pictures[channel.id]" alt="" loading="lazy" />
        <span v-else class="letter" aria-hidden="true">{{ [...channel.name][0] }}</span>
        <span v-if="downloading" class="deleting" :title="downloading.reason">{{ downloading.label }}</span>
      </span>
      <span class="title">{{ channel.name }}</span>
    </button>
    <span v-if="channel.groups.length" class="meta">{{ channel.groups.join(', ') }}</span>
    <span v-if="channel.error" class="error">{{ channel.error }}</span>
  </li>
</template>
