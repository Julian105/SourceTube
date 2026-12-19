import { join } from 'node:path'
import { BrowserWindow, Notification } from 'electron'
import type { Events } from '../shared/api'

let window: BrowserWindow | null = null

export const currentWindow = (): BrowserWindow | null => window

export function send<K extends keyof Events>(event: K, data: Events[K]): void {
  window?.webContents.send(`event:${event}`, data)
}

export function focusWindow(): void {
  if (window?.isMinimized()) window.restore()
  window?.show()
  window?.focus()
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

export function createWindow(): void {
  window = new BrowserWindow({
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
  window.on('closed', () => (window = null))
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}
