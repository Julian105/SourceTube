import { contextBridge, ipcRenderer } from 'electron'
import { METHODS, type Events } from '../shared/api'

const EVENTS: (keyof Events)[] = ['downloads', 'library', 'connection', 'move', 'subscriptions', 'feed', 'show', 'settings', 'playlists', 'channelPictures']

contextBridge.exposeInMainWorld('api', {
  ...Object.fromEntries(METHODS.map((name) => [name, (...args: unknown[]) => ipcRenderer.invoke(name, ...args)])),
  on: (event: keyof Events, callback: (data: unknown) => void) => {
    if (EVENTS.includes(event)) ipcRenderer.on(`event:${event}`, (_e, data) => callback(data))
  }
})
