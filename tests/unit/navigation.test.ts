import { beforeEach, describe, expect, it, vi } from 'vitest'
import { back, forward, go, listenForBackAndForward, nav } from '../../src/renderer/src/store/navigation'

beforeEach(() => Object.assign(nav, { page: { name: 'search' }, history: [], ahead: [], found: '' }))
const visit = (): void => {
  go({ name: 'library' })
  go({ name: 'history' })
}

describe('going back and forward', () => {
  it('walks through the pages in both directions, and stops at the ends', () => {
    visit()
    const seen = [back, back, back, forward, forward, forward].map((step) => {
      step()
      return nav.page.name
    })
    expect(seen).toEqual(['library', 'search', 'search', 'library', 'history', 'history'])
  })
  it('has nothing ahead once you open another page', () => {
    visit()
    back()
    go({ name: 'settings' })
    forward()
    expect(nav.page.name).toBe('settings')
    back()
    expect(nav.page.name).toBe('library')
  })
})

describe('mouse and keyboard', () => {
  const listeners: Record<string, (event: object) => void> = {}
  listenForBackAndForward({ addEventListener: (name: string, listener: never) => (listeners[name] = listener) } as never)
  const send = (name: string, event: object): [string, boolean] => {
    const preventDefault = vi.fn()
    listeners[name]!({ ...event, preventDefault })
    return [nav.page.name, preventDefault.mock.calls.length > 0]
  }

  it('uses the side buttons, and leaves the others alone', () => {
    visit()
    expect([0, 1, 2].map((button) => send('mouseup', { button }))).toEqual(Array(3).fill(['history', false]))
    expect([3, 4].map((button) => send('mouseup', { button }))).toEqual([['library', true], ['history', true]])
  })
  it('uses Alt with the arrow keys, but not arrow keys alone', () => {
    visit()
    expect(send('keydown', { key: 'ArrowLeft' })).toEqual(['history', false])
    expect(send('keydown', { key: 'ArrowLeft', altKey: true, ctrlKey: true })).toEqual(['history', false])
    expect(send('keydown', { key: 'ArrowLeft', altKey: true })).toEqual(['library', true])
    expect(send('keydown', { key: 'ArrowRight', altKey: true })).toEqual(['history', true])
  })
})
