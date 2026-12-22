import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Database, type StoredVideo } from '../../src/main/db'
import { registerIpc } from '../../src/main/ipc'
import { Thumbnails } from '../../src/main/thumbnails'
import { METHODS } from '../../src/shared/api'
import { defaultSettings } from '../../src/shared/settings'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  openPath: vi.fn(async (_path: string) => ''),
  showItemInFolder: vi.fn()
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (name: string, handler: (event: unknown, ...args: unknown[]) => unknown) => electron.handlers.set(name, handler) },
  shell: { openPath: electron.openPath, showItemInFolder: electron.showItemInFolder },
  dialog: {}, BrowserWindow: class {}
}))
const opened = vi.hoisted(() => [] as unknown[])
/** The news that windows were sent. */
const sent = vi.hoisted(() => [] as string[])
vi.mock('../../src/main/window', async (original) => ({
  ...await original<typeof import('../../src/main/window')>(), newWindow: (show?: unknown) => void opened.push(show ?? 'nothing'),
  send: (event: string) => void sent.push(event)
}))

const ID = 'jNQXAC9IVRw'
const CHANNEL = `UC${'a'.repeat(22)}`
let dir: string
let db: Database
/** What reached the parts behind the interface: "queue.pause" with its arguments. */
let reached: [string, ...unknown[]][]
let usable: boolean

const part = (name: string, extra: object = {}): never => new Proxy(extra, {
  get: (target, key) => Reflect.get(target, key) ?? (async (...args: unknown[]) => void reached.push([`${name}.${String(key)}`, ...args]))
}) as never
/** Like a call from the interface: whatever it throws, synchronously or not, becomes a rejection. */
const call = async (name: string, ...args: unknown[]): Promise<unknown> => electron.handlers.get(name)!({}, ...args)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sourcetube-ipc-'))
  db = new Database(join(dir, 'x.db'), defaultSettings(dir))
  reached = []
  usable = true
  electron.handlers.clear()
  electron.openPath.mockClear()
  registerIpc({
    settingsChanged: () => reached.push(['settingsChanged']), db, session: part('session'), library: part('library'), queue: part('queue'), subscriptions: part('subscriptions'),
    autoDownload: part('autoDownload'), pictures: part('pictures'), playing: part('playing'), posts: part('posts'), comments: part('comments'), ytdlp: part('ytdlp'),
    connection: part('connection', { assertUsable: () => { if (!usable) throw new Error('blocked') } })
  })
})
afterEach(() => rmSync(dir, { recursive: true }))

const addVideo = (missing: boolean): string => {
  const filePath = join(dir, missing ? 'gone.mp4' : 'x.db')
  db.addVideo({
    id: ID, title: 'T', channel: 'C', duration: 1, viewCount: 1, description: '', uploadDate: null, filePath, folder: dir,
    fileSize: 1, audioOnly: false, downloadedAt: 1
  } as StoredVideo)
  return filePath
}

describe('requests from the interface', () => {
  it('answers exactly the functions that are declared', () => {
    expect([...electron.handlers.keys()].sort()).toEqual([...METHODS].sort())
  })
  it.each([
    'details', 'comments', 'subtitles', 'chapters', 'openExternally', 'showInFolder', 'deleteVideo', 'setKeep', 'saveProgress', 'setPlaying', 'removeFromHistory',
    'pauseDownload', 'resumeDownload', 'cancelDownload'
  ])('%s refuses anything that is not a video ID', async (name) => {
    for (const id of ['../../etc/passwd', '', null, 5, `${ID}x`, `${ID}\n`, [ID]]) await expect(call(name, id, 1, 1)).rejects.toThrow('not a valid video ID')
    expect(reached).toEqual([])
  })
  it.each(['subscribe', 'unsubscribe', 'updateSubscription', 'channel', 'posts'])('%s refuses anything that is not a channel', async (name) => {
    for (const id of ['UCshort', '../x', null, `${CHANNEL}/x`, {}]) await expect(call(name, id, '')).rejects.toThrow('not a valid channel')
    expect(reached).toEqual([])
  })
  it('refuses anything that is not a playlist', async () => {
    for (const id of ['', 'short', '../../x/y/z/etc', null, 'PLa1F2ddGya_-&x=1']) await expect(call('playlist', id, 1)).rejects.toThrow('not a valid playlist')
    await call('playlist', 'PLa1F2ddGya_-', 1e9)
    expect(reached).toEqual([['ytdlp.playlist', 'PLa1F2ddGya_-', 50]])
  })
  it('loads replies only with a marker from YouTube', async () => {
    for (const next of [null, '', 'a b', { x: 1 }]) await expect(call('commentReplies', next)).rejects.toThrow('cannot be loaded')
    await call('commentReplies', 'abc%3D')
    expect(reached).toEqual([['comments.replies', 'abc%3D']])
  })
  it('marks a video only if that is really asked for', async () => {
    await call('setKeep', ID, true)
    await call('setKeep', ID, 'false')
    expect(reached).toEqual([['library.setKeep', ID, true], ['library.setKeep', ID, false]])
  })
  it('refuses to start a download without a valid ID', async () => {
    for (const video of [null, undefined, {}, { id: '--exec' }]) await expect(call('startDownload', video)).rejects.toThrow('not a valid video ID')
    expect(reached).toEqual([])
  })
  it('opens another window only for pages that exist and real videos, and passes on nothing else', async () => {
    opened.length = 0
    await call('newWindow')
    await call('newWindow', 'library')
    await call('newWindow', { id: ID, title: 'T', thumbnail: 'https://evil.example/x.jpg', extra: '<script>' })
    await expect(call('newWindow', 'nowhere')).rejects.toThrow('does not exist')
    await expect(call('newWindow', { id: 'bad' })).rejects.toThrow('not a valid video')
    await expect(call('newWindow', 5)).rejects.toThrow('not a valid video')
    expect(opened).toEqual(['nothing', 'library', {
      id: ID, title: 'T', channel: '', channelId: '', duration: null, viewCount: null, live: false, thumbnail: `https://i.ytimg.com/vi/${ID}/mqdefault.jpg`
    }])
  })
  it('tells every window about changed channel settings', async () => {
    db.channels.add(CHANNEL, 'C')
    sent.length = 0
    await call('updateSubscription', CHANNEL, { neverDownload: true })
    expect(db.channels.get(CHANNEL)!.neverDownload).toBe(true)
    expect(sent).toContain('feed')
  })
  it('keeps numbers within limits', async () => {
    await call('search', ` ${'x'.repeat(400)} `, 99)
    await call('search', 'a', 'nonsense')
    await call('comments', ID, 'odd', 'not a <token>', -5, 'yes')
    await call('comments', ID, 'new', 'abc%3D', 20, true)
    await call('channel', '@Blender', 'odd', 1e9)
    expect(reached).toEqual([
      ['ytdlp.search', 'x'.repeat(300), 10], ['ytdlp.search', 'a', 1], ['comments.read', ID, 'top', null, 0, false], ['comments.read', ID, 'new', 'abc%3D', 20, true], ['ytdlp.channel', '@Blender', 'videos', 50]
    ])
    await expect(call('downloadLatest', CHANNEL, 500)).rejects.toThrow('not available')
  })
  it('opens only files that the library knows and that exist', async () => {
    await expect(call('openExternally', ID)).rejects.toThrow('no longer there')
    addVideo(true)
    await expect(call('openExternally', ID)).rejects.toThrow('no longer there')
    expect(electron.openPath).not.toHaveBeenCalled()
    const path = addVideo(false)
    await call('openExternally', ID)
    expect(electron.openPath).toHaveBeenCalledWith(path)
    electron.openPath.mockResolvedValueOnce('No application found')
    await expect(call('openExternally', ID)).rejects.toThrow('No application found')
  })
  it('saves all of a settings change or nothing', async () => {
    await expect(call('setSettings', { quality: '1080', parallelDownloads: -5 })).rejects.toThrow('not valid')
    await expect(call('setSettings', { unknown: 1 })).rejects.toThrow('not valid')
    expect(db.settings().quality).toBe('720')
    expect(reached).toEqual([])
    expect(await call('setSettings', { quality: '1080' })).toMatchObject({ quality: '1080' })
    expect(reached.map(([name]) => name)).toEqual(['settingsChanged', 'connection.update', 'queue.next'])
  })
  it('starts fetching the newest videos right after that is switched on, but not before the connection is updated', async () => {
    await call('setSettings', { feedDownloads: 30, connection: 'vpn' })
    expect(reached.map(([name]) => name)).toEqual(['settingsChanged', 'connection.update', 'queue.next', 'autoDownload.run'])
  })
  it('uses the settings for a download, except for valid choices made for this one', async () => {
    const video = { id: ID, title: 'T' }
    await call('startDownload', video, { quality: '480', videoFormat: 'nonsense' })
    expect(reached[0]).toMatchObject(['queue.add', video, { quality: '480', videoFormat: db.settings().videoFormat, folder: dir }])
  })
  it('uses the quality of the channel, unless another one was chosen for this download', async () => {
    db.channels.add(CHANNEL, 'C')
    db.channels.update(CHANNEL, { quality: '1080' })
    const video = { id: ID, title: 'T', channelId: CHANNEL }
    await call('startDownload', video)
    await call('startDownload', video, { quality: '480' })
    await call('startDownload', { ...video, channelId: `UC${'b'.repeat(22)}` })
    await call('startDownload', { ...video, channelId: { no: 'text' } })
    expect(reached.map(([, , options]) => (options as { quality: string }).quality)).toEqual(['1080', '480', '720', '720'])
    expect(reached[0]![2]).toMatchObject({ videoFormat: 'compatible', folder: dir })
  })
  it('asks YouTube nothing while the connection is blocked', async () => {
    usable = false
    await expect(call('posts', '@Blender', null)).rejects.toThrow('blocked')
    await expect(call('checkFeeds')).rejects.toThrow('blocked')
    expect(reached).toEqual([])
  })
})

describe('playlists and backup', () => {
  it('changes playlists only for real videos', async () => {
    const id = await call('createPlaylist', 'Music')
    await expect(call('addToPlaylist', id, { id: '../x' })).rejects.toThrow('not a valid video ID')
    await call('addToPlaylist', id, { id: ID, title: 'T' })
    expect(await call('playlistVideos', id)).toMatchObject([{ id: ID }])
    expect(await call('playlistVideos', 'nonsense')).toEqual([])
    await expect(call('createPlaylist', 'music')).rejects.toThrow('already')
  })
  it('does nothing without a window to ask in', async () => {
    expect([await call('saveBackup'), await call('loadBackup')]).toEqual([false, null])
  })
})

describe('thumbnails', () => {
  const answering = (response: () => Response): Thumbnails => new Thumbnails(join(dir, 'a', 'thumbs'), { fetch: async () => response() } as never)

  it('keeps pictures, replaces them, and removes them', async () => {
    let content = 'one'
    const thumbnails = answering(() => new Response(content))
    await thumbnails.save(ID)
    content = 'two'
    await thumbnails.save(ID)
    expect(readFileSync(thumbnails.path(ID), 'utf8')).toBe('two')
    await thumbnails.remove(ID)
    await thumbnails.remove(ID)
    expect(existsSync(thumbnails.path(ID))).toBe(false)
  })
  it('does not save an error page as a picture', async () => {
    const thumbnails = answering(() => new Response('Not found', { status: 404 }))
    await thumbnails.save(ID)
    expect(existsSync(thumbnails.path(ID))).toBe(false)
  })
})
