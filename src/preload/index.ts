import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Api } from '../shared/types'

function listen<T extends unknown[]>(channel: string, callback: (...args: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, ...args: unknown[]): void => callback(...(args as T))
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: Api = {
  search: (query, page) => ipcRenderer.invoke('search', query, page),
  details: (id) => ipcRenderer.invoke('details', id),
  startDownload: (video, overrides) => ipcRenderer.invoke('download-start', video, overrides),
  cancelDownload: (id) => ipcRenderer.invoke('download-cancel', id),
  downloads: () => ipcRenderer.invoke('downloads'),
  library: () => ipcRenderer.invoke('library'),
  getSettings: () => ipcRenderer.invoke('settings-get'),
  setSettings: (patch) => ipcRenderer.invoke('settings-set', patch),
  pickFolder: (current) => ipcRenderer.invoke('folder-pick', current),
  checkFolder: (folder) => ipcRenderer.invoke('folder-check', folder),
  openExternally: (id) => ipcRenderer.invoke('open-externally', id),
  showInFolder: (id) => ipcRenderer.invoke('show-in-folder', id),
  toolVersion: () => ipcRenderer.invoke('tool-version'),
  onDownloads: (callback) => listen('downloads', callback),
  onLibraryChanged: (callback) => listen('library-changed', callback)
}

contextBridge.exposeInMainWorld('api', api)
