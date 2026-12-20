<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { downloadFromList, errorText, menu, nav, starting } from '../store'
import { useVideo } from '../useVideo'
import { menuEntries, placeMenu, type MenuEntry } from '../videoMenu'

const props = defineProps<{ target: NonNullable<typeof menu.open> }>()
const { saved, current } = useVideo(() => props.target.video.id)
const entries = computed(() => menuEntries(props.target.video, {
  saved: saved.value !== null, keep: saved.value?.keep === true, asking: asking.value, starting: starting.has(props.target.video.id), current: current.value
}))
const box = ref<HTMLElement | null>(null)
const place = ref({ left: '0', top: '0' })
const problem = ref('')
const asking = ref(false)
const before = document.activeElement

const close = (): void => {
  if (menu.open === props.target) menu.open = null
}
async function choose(action: MenuEntry['action']): Promise<void> {
  if (!action) return
  if (action === 'close') return close()
  if (action === 'askDelete') return void (asking.value = true)
  problem.value = ''
  const { video } = props.target
  try {
    if (action === 'download') await downloadFromList(video)
    else if (action === 'keep' || action === 'allowDeleting') await window.api.setKeep(video.id, action === 'keep')
    else await window.api[action](video.id)
    close()
  } catch (error) {
    problem.value = errorText(error)
  }
}
async function fit(): Promise<void> {
  await nextTick()
  if (!box.value) return
  const { offsetWidth, offsetHeight } = box.value
  place.value = {
    left: `${placeMenu(props.target.x, offsetWidth, window.innerWidth)}px`,
    top: `${placeMenu(props.target.y, offsetHeight, window.innerHeight)}px`
  }
}
function move(step: number): void {
  const buttons = [...(box.value?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])]
  const at = buttons.indexOf(document.activeElement as HTMLElement)
  buttons[at < 0 ? (step > 0 ? 0 : buttons.length - 1) : (at + step + buttons.length) % buttons.length]?.focus()
}

/** Keeps the keyboard working, also when the entry that had the focus is replaced. */
function takeFocus(): void {
  if (!box.value || (box.value !== document.activeElement && box.value.contains(document.activeElement))) return
  box.value.focus()
  move(1)
}

watch([entries, problem], async () => {
  await fit()
  takeFocus()
})
watch(() => nav.page, close)
onMounted(async () => {
  window.addEventListener('blur', close)
  window.addEventListener('resize', close)
  await fit()
  takeFocus()
})
onBeforeUnmount(() => {
  window.removeEventListener('blur', close)
  window.removeEventListener('resize', close)
  if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true })
})
</script>

<template>
  <!-- Lies over everything, so that a click next to the menu only closes it. -->
  <div class="menu-back" @pointerdown.self="close" @wheel.passive="close" @contextmenu.prevent>
    <div ref="box" class="menu" role="menu" tabindex="-1" :aria-label="target.video.title" :style="place"
      @keydown.esc="close" @keydown.tab.prevent="close" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)">
      <button v-for="{ label, action, danger } in entries" :key="label" role="menuitem" :class="{ risky: danger }" :disabled="!action" @click="choose(action)">{{ label }}</button>
      <p v-if="problem" class="error" role="alert">{{ problem }}</p>
    </div>
  </div>
</template>
