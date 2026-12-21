import { join } from 'node:path'
import { BrowserWindow, Notification } from 'electron'
import type { Events, Shown } from '../shared/api'
import type { VideoSummary } from '../shared/types'

/** Open windows, the one used last at the end. */
let windows: BrowserWindow[] = []

export const currentWindow = (): BrowserWindow | null => windows.at(-1) ?? null
export const isFocused = (): boolean => windows.some((window) => window.isFocused())

export function send<K extends keyof Events>(event: K, data: Events[K]): void {
  for (const window of windows) if (!window.isDestroyed()) window.webContents.send(`event:${event}`, data)
}

/** Brings a window to the front, or opens one. It then shows this video, or the subscriptions for null. */
export function openWindow(show?: VideoSummary | null): void {
  const window = currentWindow() ?? createWindow()
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  if (show !== undefined) showIn(window, show)
}

/** Always a new window, which shows this once it is ready. */
export function newWindow(show?: Shown): void {
  const window = createWindow()
  if (show !== undefined) showIn(window, show)
}

function showIn(window: BrowserWindow, show: Shown | null): void {
  const tell = (): void => window.webContents.send('event:show', show)
  if (window.webContents.isLoading()) window.webContents.once('did-finish-load', tell)
  else tell()
}

/** Kept until they are closed, or a click on them would do nothing. */
const notifications = new Set<Notification>()

export function notify(title: string, body: string, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({ title, body })
  notifications.add(notification)
  notification.on('click', onClick)
  for (const end of ['click', 'close', 'failed'] as const) notification.on(end as 'close', () => notifications.delete(notification))
  notification.show()
}

export function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    title: 'SourceTube',
    backgroundColor: '#1b1b1d',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      spellcheck: false
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  windows.push(window)
  const remove = (): BrowserWindow[] => (windows = windows.filter((other) => other !== window))
  window.on('focus', () => remove().push(window))
  window.on('closed', remove)
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  return window
}
