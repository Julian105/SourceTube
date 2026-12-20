import { beforeEach, describe, expect, it } from 'vitest'
import { back, go, nav, showName } from '../../src/renderer/src/store/navigation'
import { windowTitle } from '../../src/renderer/src/windowTitle'

const video = (title: string): never => ({ name: 'video', video: { id: 'a', title } }) as never

describe('the name of a window', () => {
  it('says what is open in it', () => {
    expect(windowTitle(video('Big Buck Bunny'), '', 'old search')).toBe('Big Buck Bunny - SourceTube')
    expect(windowTitle({ name: 'channel', ref: '@b', title: 'Blender' }, '', '')).toBe('Blender - SourceTube')
    expect(windowTitle({ name: 'search' }, '', 'cats')).toBe('Search: cats - SourceTube')
    expect(windowTitle({ name: 'library' }, '', 'cats')).toBe('Library - SourceTube')
  })
  it('uses a name that arrives later, and something general until then', () => {
    expect(windowTitle(video(''), '', '')).toBe('Video - SourceTube')
    expect(windowTitle(video(''), 'Found', '')).toBe('Found - SourceTube')
    expect(windowTitle({ name: 'playlist', id: 'PL' }, '', '')).toBe('Playlist - SourceTube')
    expect(windowTitle({ name: 'search' }, '', '')).toBe('Search - SourceTube')
  })
})

describe('a name that was found', () => {
  beforeEach(() => Object.assign(nav, { page: { name: 'search' }, history: [], found: '' }))
  it('is forgotten when another page is opened', () => {
    go({ name: 'playlist', id: 'PL' })
    showName('My series')
    go({ name: 'playlist', id: 'PL' }) // Already open.
    expect(nav.found).toBe('My series')
    go({ name: 'library' })
    expect(nav.found).toBe('')
    showName('x')
    back()
    expect(nav.found).toBe('')
  })
})
