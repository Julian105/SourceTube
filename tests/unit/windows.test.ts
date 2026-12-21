import { beforeEach, describe, expect, it, vi } from 'vitest'

class FakeWindow {
  static all: FakeWindow[] = []
  static options: unknown[] = []
  listeners = new Map<string, () => void>()
  sent: unknown[][] = []
  focused = false
  minimized = false
  loading = true
  webContents = {
    send: (...args: unknown[]) => this.sent.push(args), setWindowOpenHandler: () => {}, on: () => {},
    isLoading: () => this.loading, once: (name: string, then: () => void) => this.listeners.set(name, then)
  }
  constructor(options: unknown) {
    FakeWindow.options.push(options)
    FakeWindow.all.push(this)
  }
  on = (name: string, then: () => void): void => void this.listeners.set(name, then)
  emit(name: string): void { this.listeners.get(name)?.() }
  isDestroyed = (): boolean => false
  isFocused = (): boolean => this.focused
  isMinimized = (): boolean => this.minimized
  restore = (): boolean => (this.minimized = false)
  show = (): void => {}
  focus = (): void => { this.focused = true }
  loadFile = async (): Promise<void> => {}
  loadURL = async (): Promise<void> => {}
  loaded(): void { this.loading = false; this.emit('did-finish-load') }
}
vi.mock('electron', () => ({ BrowserWindow: FakeWindow, Notification: class {} }))

let windows: typeof import('../../src/main/window')
beforeEach(async () => {
  FakeWindow.all = []
  FakeWindow.options = []
  vi.resetModules()
  windows = await import('../../src/main/window')
})

describe('windows', () => {
  it('all hear the same news', () => {
    windows.createWindow()
    windows.createWindow()
    windows.send('library', null)
    expect(FakeWindow.all.map((window) => window.sent)).toEqual([[['event:library', null]], [['event:library', null]]])
    FakeWindow.all[0]!.emit('closed')
    windows.send('feed', null)
    expect(FakeWindow.all.map((window) => window.sent.length)).toEqual([1, 2])
  })
  it('are locked down, every one of them', () => {
    windows.createWindow()
    windows.createWindow()
    for (const options of FakeWindow.options) expect(options).toMatchObject({ webPreferences: { sandbox: true, contextIsolation: true } })
  })
  it('come to the front, the one used last', () => {
    windows.createWindow()
    windows.createWindow()
    const [first, second] = FakeWindow.all as [FakeWindow, FakeWindow]
    first.minimized = true
    first.emit('focus')
    windows.openWindow()
    expect([first.focused, first.minimized, second.focused]).toEqual([true, false, false])
    expect(windows.currentWindow()).toBe(first)
    first.emit('closed')
    expect(windows.currentWindow()).toBe(second)
  })
  it('open again if none is left, and then show what was asked for once they are ready', () => {
    windows.openWindow({ id: 'a' } as never)
    const [window] = FakeWindow.all as [FakeWindow]
    expect(window.sent).toEqual([])
    window.loaded()
    expect(window.sent).toEqual([['event:show', { id: 'a' }]])
    windows.openWindow(null)
    expect(FakeWindow.all).toHaveLength(1)
    expect(window.sent.at(-1)).toEqual(['event:show', null])
  })
  it('can always open another one, which shows a page or video once it is ready', () => {
    windows.createWindow()
    windows.newWindow('library')
    windows.newWindow()
    const [, second, third] = FakeWindow.all as [FakeWindow, FakeWindow, FakeWindow]
    expect(FakeWindow.all).toHaveLength(3)
    expect(second.sent).toEqual([])
    second.loaded()
    third.loaded()
    expect([FakeWindow.all[0]!.sent, second.sent, third.sent]).toEqual([[], [['event:show', 'library']], []])
  })
  it('know whether you are looking at any of them', () => {
    expect(windows.isFocused()).toBe(false)
    windows.createWindow()
    windows.createWindow()
    expect(windows.isFocused()).toBe(false)
    FakeWindow.all[1]!.focused = true
    expect(windows.isFocused()).toBe(true)
  })
})
