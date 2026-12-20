<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

/** Put this below a list. It asks for more shortly before you reach the end. "shown" is how many there are now. */
const props = defineProps<{ shown: number }>()
const emit = defineEmits<{ more: [] }>()
const end = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null

function look(): void {
  observer?.disconnect()
  if (end.value) observer?.observe(end.value) // Reports at once, so this goes on until the window is full.
}
onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) emit('more')
  }, { root: end.value!.closest('main'), rootMargin: '1000px' })
  look()
})
watch(() => props.shown, look, { flush: 'post' })
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="end" aria-hidden="true"></div>
</template>
