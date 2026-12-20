import { describe, expect, it } from 'vitest'
import { menuEntries, placeMenu } from '../../src/renderer/src/videoMenu'

const entries = (state: object = {}, live = false): unknown[] =>
  menuEntries({ id: 'a', live } as never, { saved: false, starting: false, current: null, ...state }).map(({ label, action }) => [label, action])
const queued = (status: string): unknown[] => entries({ current: { status } })

describe('menu of a video', () => {
  it('offers the download', () => {
    expect(entries()).toEqual([['Download', 'download']])
  })
  it('says why there is nothing to download', () => {
    expect(entries({ saved: true })).toEqual([['Already downloaded', null]])
    expect(entries({ starting: true })).toEqual([['Starting the download…', null]])
    expect(entries({}, true)).toEqual([['Live streams cannot be downloaded', null]])
  })
  it('controls a download in the queue', () => {
    const cancel = ['Cancel download', 'cancelDownload']
    expect(queued('queued')).toEqual([['Pause download', 'pauseDownload'], cancel])
    expect(queued('downloading')).toEqual([['Pause download', 'pauseDownload'], cancel])
    expect(queued('paused')).toEqual([['Resume download', 'resumeDownload'], cancel])
    expect(queued('processing')).toEqual([cancel])
    expect(queued('error')).toEqual([['Try again', 'resumeDownload'], ['Remove download', 'cancelDownload']])
  })
  it('opens at the mouse, but stays inside the window', () => {
    expect(placeMenu(100, 200, 1000)).toBe(100)
    expect(placeMenu(950, 200, 1000)).toBe(792)
    expect(placeMenu(2, 200, 1000)).toBe(8)
    expect(placeMenu(50, 200, 150)).toBe(8)
  })
})
