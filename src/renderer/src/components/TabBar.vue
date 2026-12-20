<script setup lang="ts" generic="T extends string">
const props = defineProps<{ tabs: [key: T, label: string][]; selected: T; label: string }>()
const emit = defineEmits<{ select: [key: T] }>()

/** Arrow keys move between tabs, as usual for a tab bar. */
function move(event: KeyboardEvent, step: number): void {
  const index = props.tabs.findIndex(([key]) => key === props.selected)
  const next = (index + step + props.tabs.length) % props.tabs.length
  emit('select', props.tabs[next]![0])
  const bar = event.currentTarget as HTMLElement
  ;(bar.children[next] as HTMLElement).focus()
}
</script>

<template>
  <div class="tabbar" role="tablist" :aria-label="label" @keydown.left.exact.prevent="move($event, -1)" @keydown.right.exact.prevent="move($event, 1)">
    <button v-for="[key, text] in tabs" :key="key" role="tab" :aria-selected="key === selected" :tabindex="key === selected ? 0 : -1"
      @click="emit('select', key)">{{ text }}</button>
  </div>
</template>
