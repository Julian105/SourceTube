import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dialog, ipcMain, shell, type Session } from 'electron'
import { MENU_PAGES, type Methods } from '../shared/api'
import { cleanSettings, downloadOptions } from '../shared/settings'
import { isChannelId, isChannelRef } from '../shared/channel'
import { CHANNEL_TABS, LATEST_COUNTS, type LibraryVideo } from '../shared/types'
import { isPlaylistId, isVideoId } from '../shared/videoId'
import type { Database } from './db'
import type { AutoDownload } from './autoDownload'
import type { ChannelPictures } from './channelPictures'
import { cleanChannelOptions } from './channelStore'
import { cleanVideo, exportBackup, importBackup } from './backup'
import { readChapters } from './chapters'
import type { Comments } from './comments'
import { checkFolder } from './folder'
import { FREETUBE_FILES, readFreeTube } from './freetube'
import type { Library } from './library'
import type { Connection } from './network/connection'
import { listInterfaces } from './network/health'
import type { Playing } from './playing'
import type { PostReader } from './posts'
import type { Queue } from './queue'
import { readSubtitles } from './subtitles'
import type { Subscriptions } from './subscriptions'
import { checkTools } from './tools'
import { isToken } from './webClient'
import { currentWindow, newWindow, send } from './window'
import type { Ytdlp } from './ytdlp'

interface Services {
  db: Database
  library: Library
  queue: Queue
  subscriptions: Subscriptions
  autoDownload: AutoDownload
  pictures: ChannelPictures
  playing: Playing
  posts: PostReader
  comments: Comments
  ytdlp: Ytdlp
  connection: Connection
  session: Session
  settingsChanged(): void
}

const BACKUP_FILES = [{ name: 'SourceTube backup', extensions: ['json'] }]

/** Answers the interface. Arguments are checked here, because types do not exist at run time. */
export function registerIpc({ db, library, queue, subscriptions, autoDownload, pictures, playing, posts, comments, ytdlp, connection, session, settingsChanged }: Services): void {
  const requireId = (id: unknown): string => {
    if (!isVideoId(id)) throw new Error('That is not a valid video ID.')
    return id
  }
  const requireChannel = (id: unknown): string => {
    if (!isChannelId(id)) throw new Error('That is not a valid channel.')
    return id
  }
  const requireVideo = (id: unknown): LibraryVideo => {
    const video = db.video(requireId(id))
    if (!video || video.missing) throw new Error('The file is no longer there.')
    return video
  }

  const changePlaylists = <T>(change: () => T): T => {
    const result = change()
    send('playlists', null)
    return result
  }
  const cleanQuery = (query: unknown): string => String(query).trim().slice(0, 300)
  const pageNumber = (page: unknown, last: number): number => Math.min(last, Math.max(1, Number(page) || 1))

  const methods: Methods = {
    search: (query, page) => ytdlp.search(cleanQuery(query), pageNumber(page, 10)),
    searchChannels: (query, page) => ytdlp.searchChannels(cleanQuery(query), pageNumber(page, 10)),
    playlist: async (id, page) => {
      if (!isPlaylistId(id)) throw new Error('That is not a valid playlist.')
      return ytdlp.playlist(id, pageNumber(page, 50))
    },
    details: (id) => ytdlp.details(requireId(id)),
    comments: async (id, sort, next, shown, replies) =>
      comments.read(requireId(id), sort === 'new' ? 'new' : 'top', isToken(next) ? next : null, Math.max(0, Number(shown) || 0), replies === true),
    commentReplies: async (next) => {
      if (!isToken(next)) throw new Error('These replies cannot be loaded.')
      return comments.replies(next)
    },
    library: async () => db.videos(),
    subtitles: (id) => readSubtitles(requireVideo(id).filePath),
    chapters: async (id) => readChapters(requireVideo(id).filePath),
    openExternally: async (id) => {
      const error = await shell.openPath(requireVideo(id).filePath)
      if (error) throw new Error(error)
    },
    showInFolder: async (id) => shell.showItemInFolder(requireVideo(id).filePath),

    deleteVideo: (id) => library.remove(requireId(id)),
    setKeep: async (id, keep) => library.setKeep(requireId(id), keep === true),
    forgetMissing: async () => library.forgetMissing(),
    scanFolder: () => library.scan(db.settings().folder),
    moveVideos: (from) => library.move(String(from), db.settings().folder),
    stopMoving: async () => library.stopMoving(),

    playlists: async () => db.playlists.list(),
    playlistVideos: async (id) => db.playlists.videos(Number(id) || 0),
    createPlaylist: async (name) => changePlaylists(() => db.playlists.create(String(name))),
    renamePlaylist: async (id, name) => changePlaylists(() => db.playlists.rename(Number(id) || 0, String(name))),
    deletePlaylist: async (id) => changePlaylists(() => db.playlists.remove(Number(id) || 0)),
    addToPlaylist: async (id, video) => {
      requireId(video?.id)
      changePlaylists(() => db.playlists.add(Number(id) || 0, video))
    },
    removeFromPlaylist: async (id, videoId) => changePlaylists(() => db.playlists.take(Number(id) || 0, requireId(videoId))),

    saveBackup: async () => {
      const window = currentWindow()
      if (!window) return false
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        title: 'Save a backup', defaultPath: `SourceTube backup ${new Date().toISOString().slice(0, 10)}.json`, filters: BACKUP_FILES
      })
      if (canceled || !filePath) return false
      await writeFile(filePath, exportBackup(db))
      return true
    },
    loadBackup: async () => {
      const window = currentWindow()
      if (!window) return null
      const { filePaths: [path] } = await dialog.showOpenDialog(window, { title: 'Choose a SourceTube backup', filters: BACKUP_FILES, properties: ['openFile'] })
      if (!path) return null
      const result = importBackup(db, await readFile(path, 'utf8'))
      settingsChanged()
      send('playlists', null)
      send('library', null)
      send('feed', null)
      if (result.channels && !connection.status().blocked) void subscriptions.check().catch((error: unknown) => console.error(error))
      return result
    },

    history: async () => db.history(),
    saveProgress: async (id, position, duration) => library.saveProgress(requireId(id), Number(position), Number(duration)),
    setPlaying: async (id, isPlaying) => playing.set(requireId(id), isPlaying === true),
    removeFromHistory: async (id) => db.removeFromHistory(requireId(id)),
    clearHistory: async () => db.clearHistory(),

    channel: (ref, tab, page) => {
      if (!isChannelRef(ref)) throw new Error('That is not a valid channel.')
      return ytdlp.channel(ref, CHANNEL_TABS.includes(tab) ? tab : 'videos', pageNumber(page, 50))
    },
    posts: async (ref, next) => {
      if (!isChannelRef(ref)) throw new Error('That is not a valid channel.')
      connection.assertUsable()
      return posts.read(ref, isToken(next) ? next : null)
    },
    subscriptions: async () => db.channels.list(),
    channelPictures: async () => pictures.list(),
    subscribe: async (id, name) => subscriptions.subscribe(requireChannel(id), String(name).slice(0, 200)),
    unsubscribe: async (id) => subscriptions.unsubscribe(requireChannel(id)),
    updateSubscription: async (id, patch) => {
      db.channels.update(requireChannel(id), cleanChannelOptions(patch))
      send('feed', null) // For the other windows.
      void autoDownload.run()
    },
    downloadLatest: (id, count) => {
      if (!LATEST_COUNTS.includes(count)) throw new Error('That number of videos is not available.')
      return autoDownload.downloadLatest(requireChannel(id), count)
    },
    feed: async (kind, limit, group) =>
      db.channels.feed(kind === 'shorts' ? 'shorts' : 'videos', Math.min(2000, Math.max(1, Number(limit) || 1)), group ? String(group) : undefined),
    checkFeeds: () => {
      connection.assertUsable()
      return subscriptions.check()
    },
    subscriptionStatus: async () => subscriptions.status(),
    importFreeTube: async () => {
      let path = FREETUBE_FILES.find((file) => existsSync(file))
      const window = currentWindow()
      if (!path && window) {
        const result = await dialog.showOpenDialog(window, {
          title: 'Choose a FreeTube subscriptions file',
          filters: [{ name: 'FreeTube', extensions: ['db'] }],
          properties: ['openFile', 'showHiddenFiles']
        })
        path = result.filePaths[0]
      }
      return path ? subscriptions.importChannels(await readFreeTube(path)) : null
    },

    downloads: async () => queue.list(),
    startDownload: async (video, overrides) => {
      requireId(video?.id)
      const channel = isChannelId(video.channelId) ? db.channels.get(video.channelId) : null
      queue.add(video, downloadOptions({ ...downloadOptions(db.settings(), channel), ...cleanSettings(overrides) }))
    },
    pauseDownload: (id) => queue.pause(requireId(id)),
    resumeDownload: async (id) => queue.resume(requireId(id)),
    cancelDownload: (id) => queue.cancel(requireId(id)),

    newWindow: async (show) => {
      if (show === undefined || show === null) return newWindow()
      if (typeof show === 'string') {
        if (!MENU_PAGES.includes(show)) throw new Error('That page does not exist.')
        return newWindow(show)
      }
      const video = cleanVideo(show)
      if (!video) throw new Error('That is not a valid video ID.')
      newWindow(video)
    },

    getSettings: async () => db.settings(),
    setSettings: async (patch) => {
      const clean = cleanSettings(patch)
      if (Object.keys(clean).length !== Object.keys(patch ?? {}).length) throw new Error('That value is not valid.')
      db.saveSettings(clean)
      settingsChanged()
      await connection.update(db.settings())
      queue.next()
      if (clean.feedDownloads) void autoDownload.run()
      return db.settings()
    },
    pickFolder: async (current) => {
      const window = currentWindow()
      if (!window) return null
      const result = await dialog.showOpenDialog(window, {
        title: 'Choose where videos are saved',
        defaultPath: String(current),
        properties: ['openDirectory', 'createDirectory']
      })
      return result.canceled ? null : (result.filePaths[0] ?? null)
    },
    checkFolder: (folder) => checkFolder(String(folder)),
    toolVersion: () => ytdlp.version(),
    checkTools: async () => checkTools(),
    checkExtraArgs: (args) => ytdlp.checkExtraArgs(String(args)),

    connectionStatus: async () => connection.status(),
    networkInterfaces: async () => listInterfaces(),
    publicAddress: () => connection.publicAddress(session)
  }

  for (const [name, method] of Object.entries(methods)) {
    ipcMain.handle(name, (_event, ...args) => (method as (...args: unknown[]) => unknown)(...args))
  }
}
