<script setup lang="ts">
import { computed, ref } from 'vue'
import { isLong } from '../description'

const props = defineProps<{ text: string }>()
const KEY = 'descriptionCollapsed'
const long = computed(() => isLong(props.text))
const collapsed = ref(localStorage.getItem(KEY) === 'true')

/** Remembered for the next video. */
function toggle(): void {
  collapsed.value = !collapsed.value
  localStorage.setItem(KEY, String(collapsed.value))
}
</script>

<template>
  <div class="description">
    <div v-if="long" class="description-head">
      <strong>Description</strong>
      <button :aria-expanded="!collapsed" aria-controls="description" @click="toggle">{{ collapsed ? 'Show all' : 'Collapse' }}</button>
    </div>
    <p id="description" :class="{ collapsed: long && collapsed }">{{ text }}</p>
  </div>
</template>
