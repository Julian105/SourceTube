import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useGradually } from '../../src/renderer/src/gradually'

const numbers = (count: number): number[] => Array.from({ length: count }, (_, i) => i)

describe('long lists', () => {
  it('are shown in parts, up to the end', () => {
    const { visible, more, showMore } = useGradually(() => numbers(25), () => 0, 10)
    expect([visible.value, more.value]).toEqual([numbers(10), true])
    showMore()
    expect([visible.value, more.value]).toEqual([numbers(20), true])
    showMore()
    expect([visible.value, more.value]).toEqual([numbers(25), false])
  })
  it('have nothing more to show if they fit exactly', () => {
    const { visible, more } = useGradually(() => numbers(10), () => 0, 10)
    expect([visible.value.length, more.value]).toEqual([10, false])
  })
  it('start over for another search, but not when the list changes by itself', () => {
    const list = ref(numbers(50))
    const search = ref('')
    const { visible, showMore } = useGradually(() => list.value, () => search.value, 10)
    showMore()
    list.value = numbers(49) // One was deleted.
    expect(visible.value).toHaveLength(20)
    search.value = 'x'
    expect(visible.value).toHaveLength(10)
  })
  it('do not jump ahead when asked for more at the end', () => {
    const list = ref(numbers(5))
    const { visible, showMore } = useGradually(() => list.value, () => 0, 10)
    showMore()
    list.value = numbers(50)
    expect(visible.value).toHaveLength(10)
  })
})
