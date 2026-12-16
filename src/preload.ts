import { contextBridge, ipcRenderer } from 'electron'
import type { Cloud } from './types'
const call = (method: keyof Cloud, ...args: unknown[]) => ipcRenderer.invoke('cloud:' + method, ...args)
const api: Cloud = {
  search: (q, f) => call('search', q, f),
  news: (s, f) => call('news', s, f),
  models: (f) => call('models', f),
  library: () => call('library'),
  save: (r, b) => call('save', r, b),
  visit: (r) => call('visit', r),
  historyEnabled: (b) => call('historyEnabled', b),
  clearHistory: () => call('clearHistory'),
  clearCache: () => call('clearCache'),
  open: (url) => call('open', url),
}
contextBridge.exposeInMainWorld('cloud', api)
