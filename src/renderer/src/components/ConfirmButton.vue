<script setup lang="ts">
import { nextTick, ref } from 'vue'

defineProps<{ label: string; question: string; confirm: string }>()
const emit = defineEmits<{ confirm: [] }>()
const asking = ref(false)
const keep = ref<HTMLButtonElement | null>(null)

async function ask(): Promise<void> {
  asking.value = true
  await nextTick()
  keep.value?.focus() // The safe choice.
}
function yes(): void {
  asking.value = false
  emit('confirm')
}
</script>

<template>
  <button v-if="!asking" @click="ask">{{ label }}</button>
  <span v-else class="confirm" role="group" :aria-label="question" @keydown.esc="asking = false">
    {{ question }}
    <button class="danger" @click="yes">{{ confirm }}</button>
    <button ref="keep" @click="asking = false">Keep</button>
  </span>
</template>
