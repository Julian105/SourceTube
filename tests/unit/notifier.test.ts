import { beforeEach, describe, expect, it } from 'vitest'
import { Notifier } from '../../src/main/notifier'
import type { VideoSummary } from '../../src/shared/types'

const video = (id: string, channel = 'Blender'): VideoSummary =>
  ({ id, title: `Title ${id}`, channel, duration: 1, viewCount: 1, thumbnail: '', live: false })
let shown: { title: string; body: string; click(): void }[]
let opened: (string | null)[]
let focused: boolean
let settings: { notifyFinished: boolean; notifyNew: boolean }
let notifier: Notifier

beforeEach(() => {
  shown = []
  opened = []
  focused = false
  settings = { notifyFinished: true, notifyNew: true }
  notifier = new Notifier({
    settings: () => settings, focused: () => focused,
    show: (title, body, click) => shown.push({ title, body, click }), open: (target) => opened.push(target?.id ?? null)
  })
})

describe('desktop notifications', () => {
  it('say which download has finished, and lead to it', () => {
    notifier.finished(video('a'))
    expect(shown).toMatchObject([{ title: 'Download finished', body: 'Title a' }])
    shown[0]!.click()
    expect(opened).toEqual(['a'])
  })
  it('name a single new video, and sum up several', () => {
    notifier.newVideos([video('a')])
    notifier.newVideos([video('a'), video('b'), video('c', 'Other')])
    notifier.newVideos(['1', '2', '3', '4', '5'].map((n) => video(n, `Channel ${n}`)))
    expect(shown.map(({ title, body }) => [title, body])).toEqual([
      ['New video from Blender', 'Title a'], ['3 new videos', 'Blender, Other'], ['5 new videos', 'Channel 1, Channel 2, Channel 3 and 2 more']
    ])
    shown[0]!.click()
    shown[1]!.click()
    expect(opened).toEqual(['a', null]) // null: the list of subscriptions.
  })
  it('show titles as they are, although desktops read the text as formatting', () => {
    notifier.finished({ ...video('a'), title: 'Q&A <3' })
    notifier.newVideos([{ ...video('a', 'Tom & Co'), title: '<b>x' }])
    expect(shown.map(({ title, body }) => [title, body])).toEqual([
      ['Download finished', 'Q&amp;A &lt;3'], ['New video from Tom & Co', '&lt;b&gt;x'] // The heading is plain text.
    ])
  })
  it('stay away while you look at SourceTube, when there is nothing new, and when turned off', () => {
    notifier.newVideos([])
    settings = { notifyFinished: false, notifyNew: true }
    notifier.finished(video('a'))
    settings = { notifyFinished: true, notifyNew: false }
    notifier.newVideos([video('a')])
    focused = true
    settings = { notifyFinished: true, notifyNew: true }
    notifier.finished(video('a'))
    notifier.newVideos([video('a')])
    expect(shown).toEqual([])
  })
})
