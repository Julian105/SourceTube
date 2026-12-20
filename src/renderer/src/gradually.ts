import { computed, ref, watch, type ComputedRef } from 'vue'

/**
 * Shows a long list in parts, because drawing hundreds of videos at once is slow. Pair it with ShowMoreOnScroll.vue.
 * Starts again with the first part when "startOver" changes, but not when the list itself does.
 */
export function useGradually<T>(list: () => T[], startOver: () => unknown, step = 60): {
  visible: ComputedRef<T[]>
  more: ComputedRef<boolean>
  showMore(): void
} {
  const limit = ref(step)
  watch(startOver, () => (limit.value = step), { flush: 'sync' })
  const more = computed(() => list().length > limit.value)
  return {
    visible: computed(() => list().slice(0, limit.value)),
    more,
    showMore: () => {
      if (more.value) limit.value += step
    }
  }
}
