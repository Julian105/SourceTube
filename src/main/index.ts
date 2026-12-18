import { mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, protocol, session, shell } from 'electron'
import type { LibraryVideo, VideoSummary } from '../shared/types'
import { isVideoId } from '../shared/videoId'
import { applyToSession } from './connection'
import { Database } from './db'
import { Downloads } from './downloads'
import { checkFolder } from './folder'
import { serveFile } from './media'
import { cleanSettings } from './settings'
import { details, killAll, search, version } from './ytdlp'

protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
])

let window: BrowserWindow | null = null

function createWindow(): void {
  window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    title: 'SourceTube',
    backgroundColor: '#1b1b1d',
    autoHideMenuBar: true,
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.on('closed', () => (window = null))
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

function requireId(id: unknown): string {
  if (!isVideoId(id)) throw new Error('That is not a valid video ID.')
  return id
}

function start(): void {
  const thumbs = join(app.getPath('userData'), 'thumbnails')
  mkdirSync(thumbs, { recursive: true })
  const db = new Database(join(app.getPath('userData'), 'sourcetube.db'), {
    folder: join(app.getPath('videos'), 'SourceTube'),
    quality: '720',
    videoFormat: 'compatible',
    audioFormat: 'm4a',
    prefer60fps: false,
    theme: 'dark'
  })

  const send = (channel: string, ...args: unknown[]): void => window?.webContents.send(channel, ...args)
  const downloads = new Downloads(
    db,
    async (id) => {
      const response = await session.defaultSession.fetch(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`, {
        signal: AbortSignal.timeout(10_000)
      })
      if (response.ok) await writeFile(join(thumbs, `${id}.jpg`), Buffer.from(await response.arrayBuffer()))
    },
    (states) => send('downloads', states),
    () => send('library-changed')
  )

  // media://video/<id> and media://thumb/<id>. Only files the app knows can be read.
  protocol.handle('media', (request) => {
    const url = new URL(request.url)
    const id = url.pathname.slice(1)
    if (!isVideoId(id)) return new Response(null, { status: 400 })
    const path = url.hostname === 'thumb' ? join(thumbs, `${id}.jpg`) : db.video(id)?.filePath
    return path ? serveFile(path, request.headers.get('Range')) : new Response(null, { status: 404 })
  })

  const requireVideo = (id: unknown): LibraryVideo => {
    const video = db.video(requireId(id))
    if (!video || video.missing) throw new Error('The file is no longer there.')
    return video
  }

  ipcMain.handle('search', (_e, query: unknown, page: unknown) =>
    search(String(query).trim().slice(0, 300), Math.min(10, Math.max(1, Number(page) || 1))))
  ipcMain.handle('details', (_e, id: unknown) => details(requireId(id)))
  ipcMain.handle('download-start', (_e, video: VideoSummary, overrides: unknown) => {
    requireId(video?.id)
    downloads.start(video, { ...db.settings(), ...cleanSettings(overrides) })
  })
  ipcMain.handle('download-cancel', (_e, id: unknown) => downloads.cancel(requireId(id)))
  ipcMain.handle('downloads', () => downloads.list())
  ipcMain.handle('library', () => db.videos())
  ipcMain.handle('settings-get', () => db.settings())
  ipcMain.handle('settings-set', (_e, patch: unknown) => {
    db.saveSettings(cleanSettings(patch))
    return db.settings()
  })
  ipcMain.handle('folder-pick', async (_e, current: unknown) => {
    if (!window) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose where videos are saved',
      defaultPath: String(current),
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  ipcMain.handle('folder-check', (_e, folder: unknown) => checkFolder(String(folder)))
  ipcMain.handle('open-externally', async (_e, id: unknown) => {
    const error = await shell.openPath(requireVideo(id).filePath)
    if (error) throw new Error(error)
  })
  ipcMain.handle('show-in-folder', (_e, id: unknown) => shell.showItemInFolder(requireVideo(id).filePath))
  ipcMain.handle('tool-version', () => version())
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  void app.whenReady().then(async () => {
    await applyToSession(session.defaultSession)
    start()
    createWindow()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', killAll)
}
