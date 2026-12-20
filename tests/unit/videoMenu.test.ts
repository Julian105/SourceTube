import { describe, expect, it } from 'vitest'
import { menuEntries, placeMenu } from '../../src/renderer/src/videoMenu'

const entries = (state: object = {}, live = false): unknown[] =>
  menuEntries({ id: 'a', live } as never, { saved: false, keep: false, asking: false, starting: false, current: null, ...state }).map(({ label, action }) => [label, action])
const queued = (status: string): unknown[] => entries({ current: { status } })

describe('menu of a video', () => {
  it('offers the download', () => {
    expect(entries()).toEqual([['Download', 'download']])
  })
  it('says why there is nothing to download', () => {
    expect(entries({ starting: true })).toEqual([['Starting the download…', null]])
    expect(entries({}, true)).toEqual([['Live streams cannot be downloaded', null]])
  })
  it('asks before it deletes a downloaded video, with the harmless answer first', () => {
    expect(entries({ saved: true, asking: true })).toEqual([['Delete the file for good?', null], ['Cancel', 'close'], ['Delete', 'deleteVideo']])
  })
  it('marks a downloaded video to stay, and takes that back', () => {
    const remove = ['Delete video', 'askDelete']
    expect(entries({ saved: true })).toEqual([['Never delete automatically', 'keep'], remove])
    expect(entries({ saved: true, keep: true })).toEqual([['Allow automatic deletion', 'allowDeleting'], remove])
  })
  it('offers the download again once the file is gone, and never to delete what is not there', () => {
    expect(entries({ asking: true })).toEqual([['Download', 'download']])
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
