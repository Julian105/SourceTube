import { join } from 'node:path'
import { app, dialog, protocol, session } from 'electron'
import { isChannelId } from '../shared/channel'
import { defaultSettings } from '../shared/settings'
import { isVideoId } from '../shared/videoId'
import { AutoDownload } from './autoDownload'
import { ChannelPictures } from './channelPictures'
import { CleanFeed } from './cleanFeed'
import { CleanUnwatched } from './cleanUnwatched'
import { CleanWatched } from './cleanWatched'
import { Comments } from './comments'
import { Database } from './db'
import { startJob } from './downloadJob'
import { cleanEnvironment } from './environment'
import { checkFolder } from './folder'
import { registerIpc } from './ipc'
import { KeepNewest } from './keepNewest'
import { Lengths } from './lengths'
import { Library } from './library'
import { serveFile } from './media'
import { Connection } from './network/connection'
import { Notifier } from './notifier'
import { Playing } from './playing'
import { PostReader } from './posts'
import { Queue } from './queue'
import { Subscriptions } from './subscriptions'
import { Thumbnails } from './thumbnails'
import { showTray } from './tray'
import { createWindow, isFocused, notify, openWindow, send } from './window'
import { Ytdlp } from './ytdlp'

// This file only connects the parts. Each part lives in its own file.

protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
])

async function start(): Promise<void> {
  const data = app.getPath('userData')
  const db = new Database(join(data, 'sourcetube.db'), defaultSettings(join(app.getPath('videos'), 'SourceTube')))
  const web = session.defaultSession
  web.setSpellCheckerEnabled(false) // It would download dictionaries from Google.

  const connection = new Connection(db.settings(), (status, cut) => {
    send('connection', status)
    if (cut) void queue.restartRunning()
    else queue.next()
  })
  const ytdlp = new Ytdlp(connection, () => db.settings())
  const thumbnails = new Thumbnails(join(data, 'thumbnails'), web)
  const library = new Library(db, {
    lookUp: (id) => ytdlp.details(id),
    saveThumbnail: (id) => thumbnails.save(id),
    removeThumbnail: (id) => thumbnails.remove(id),
    onChange: () => send('library', null),
    onMove: (state) => send('move', state)
  })
  const playing = new Playing()
  /** Such videos are never deleted automatically. */
  const isNeeded = (id: string): boolean => playing.has(id) || db.isKept(id)
  const keepNewest = new KeepNewest({
    channel: (id) => db.channels.get(id),
    videos: () => db.videos(),
    remove: (id) => library.remove(id),
    isNeeded
  })
  const cleanWatched = new CleanWatched({
    settings: () => db.settings(), videos: () => db.videos(), remove: (id) => library.remove(id), isNeeded
  })
  const cleanUnwatched = new CleanUnwatched({
    settings: () => db.settings(), videos: () => db.videos(), remove: (id) => library.remove(id), isNeeded
  })
  const cleanFeed = new CleanFeed({
    settings: () => db.settings(),
    droppedOut: (count) => db.channels.droppedOut(count),
    video: (id) => db.video(id),
    remove: (id) => library.remove(id),
    isNeeded
  })
  const notifier = new Notifier({
    settings: () => db.settings(),
    focused: isFocused,
    show: notify,
    open: openWindow
  })
  const queue = new Queue({
    store: db,
    startJob: (id, options, report) => startJob(ytdlp, id, options, report),
    parallel: () => db.settings().parallelDownloads,
    online: () => !connection.status().blocked,
    onChange: (states) => send('downloads', states),
    onFinished: async (video) => {
      await thumbnails.save(video.id).catch(() => {}) // Cosmetic: never fail a finished download over it.
      db.addVideo(video)
      send('library', null)
      if (!video.auto) notifier.finished(db.video(video.id)!)
      // If it fails, for example while videos are being moved, the next download tries again.
      if (video.auto && video.channelId) await keepNewest.run(video.channelId).catch((error: unknown) => console.error(error))
      setImmediate(() => void autoDownload.run()) // There is room for the next one.
    }
  })
  const online = (): boolean => !connection.status().blocked
  const subscriptions = new Subscriptions({
    store: db.channels,
    fetch: (url, init) => web.fetch(url, init),
    online,
    interval: () => db.settings().checkEvery,
    onStatus: (status) => send('subscriptions', status),
    onNew: (videos) => notifier.newVideos(videos),
    onFeed: () => {
      send('feed', null)
      void fetchPictures()
      void fetchLengths()
      void cleanFeed.run().then(() => autoDownload.run()) // In this order, to make room first.
    }
  })
  const autoDownload = new AutoDownload({
    store: db.channels,
    settings: () => db.settings(),
    queue,
    inLibrary: (id) => db.video(id)?.missing === false, // If the file is gone, it can be fetched again.
    details: (id) => ytdlp.details(id),
    newest: async (id) => (await ytdlp.channel(id, 'videos', 1)).videos,
    checkFolder,
    online,
    onHold: (reason) => subscriptions.setHold(reason)
  })
  const pictures = new ChannelPictures({
    folder: join(data, 'channels'),
    fetch: (url, init) => web.fetch(url, init),
    channels: () => db.channels.list().map(({ id }) => id),
    wanted: () => db.settings().channelPictures,
    online,
    onChange: (all) => send('channelPictures', all)
  })
  const fetchPictures = (): Promise<void> => pictures.run().catch((error: unknown) => console.error(error))
  const lengths = new Lengths({
    store: db.channels,
    uploads: (id) => ytdlp.uploads(id),
    online,
    onChange: () => send('feed', null)
  })
  const fetchLengths = (): Promise<void> => lengths.run().catch((error: unknown) => console.error(error))
  const posts = new PostReader((url, init) => web.fetch(url, init))
  const comments = new Comments({
    fetch: (url, init) => web.fetch(url, init),
    ytdlp: (id, sort, limit, replies) => ytdlp.comments(id, sort, limit, replies)
  })
  const everyMinute = (): void => {
    void subscriptions.checkIfDue()
    void fetchPictures()
    void fetchLengths()
    void autoDownload.run() // Space may have been freed, or a stream may have ended.
  }
  const timer = setInterval(everyMinute, 60_000)
  const cleanByAge = (): void => {
    void cleanWatched.run()
    void cleanUnwatched.run()
  }
  const cleanTimer = setInterval(cleanByAge, 10 * 60_000)

  app.on('will-quit', () => {
    clearInterval(timer)
    clearInterval(cleanTimer)
    queue.close()
    ytdlp.killAll()
    connection.stop()
  })

  // media://video/<id>, media://thumb/<id> and media://channel/<id>. Only files the app knows can be read.
  protocol.handle('media', (request) => {
    const url = new URL(request.url)
    const id = url.pathname.slice(1)
    if (url.hostname === 'channel' && isChannelId(id)) return serveFile(pictures.path(id), null)
    if (!isVideoId(id)) return new Response(null, { status: 400 })
    const path = url.hostname === 'thumb' ? thumbnails.path(id) : db.video(id)?.filePath
    return path ? serveFile(path, request.headers.get('Range')) : new Response(null, { status: 404 })
  })

  const updateTray = (): void => showTray(db.settings().background, {
    open: () => openWindow(),
    check: () => void subscriptions.check().catch((error: unknown) => console.error(error)),
    quit: () => app.quit()
  })
  const settingsChanged = (): void => {
    send('settings', db.settings())
    updateTray()
    void fetchPictures()
  }
  app.on('window-all-closed', () => {
    if (!db.settings().background) app.quit()
  })

  registerIpc({ settingsChanged, db, library, queue, subscriptions, autoDownload, pictures, playing, posts, comments, ytdlp, connection, session: web })
  // The window must not load anything before its traffic goes through the gateway.
  await connection.start()
  await connection.attach(web)
  createWindow()
  updateTray()
  cleanByAge() // First, to make room.
  everyMinute()
}

/** Before that, a window would load without the gateway. */
let ready = false

cleanEnvironment(process.env)

// Look like a normal browser, instead of announcing SourceTube to every site.
app.userAgentFallback = app.userAgentFallback.replace(/ (sourcetube|electron)\/\S+/gi, '')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (ready) openWindow()
  })
  app.whenReady().then(start).then(() => (ready = true)).catch((error: unknown) => {
    dialog.showErrorBox('SourceTube could not start', error instanceof Error ? error.message : String(error))
    app.exit(1)
  })
}
