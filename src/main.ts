import { app, BrowserWindow, ipcMain, net, shell, session, dialog } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DataService } from './data'
import type { Cloud } from './types'

const index = join(__dirname, '../ui/index.html')
const appId = 'cn.zhicloud.desktop'
app.setName('知云')
app.setAppUserModelId(appId)
let store: DataService | undefined
let win: BrowserWindow | undefined

function register(data: DataService) {
  const methods = [
    'search',
    'news',
    'models',
    'library',
    'save',
    'visit',
    'historyEnabled',
    'clearHistory',
    'clearCache',
  ] as const
  function expose(key: keyof Cloud, handler: (...values: any[]) => unknown) {
    ipcMain.handle('cloud:' + key, (event, ...values) => {
      if (!win || event.sender !== win.webContents || event.senderFrame?.url !== pathToFileURL(index).href)
        throw Error('窗口不可用')
      return handler(...values)
    })
  }
  for (const key of methods) expose(key, data[key].bind(data))
  expose('open', async (value: unknown) => {
    if (typeof value !== 'string' || value.length > 4096) throw Error('无效网址')
    const link = new URL(value)
    if (!['https:', 'http:'].includes(link.protocol) || link.username || link.password)
      throw Error('不支持该链接')
    await shell.openExternal(link.href)
  })
}
async function boot() {
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  store = new DataService(join(app.getPath('userData'), 'library.sqlite'), ((url, opts) =>
    net.fetch(url as string, {
      ...opts,
      credentials: 'omit',
      bypassCustomProtocolHandlers: true,
    })) as typeof fetch)
  register(store)
  win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 780,
    minHeight: 590,
    show: false,
    backgroundColor: '#F1F6FC',
    title: '知云',
    icon: join(__dirname, '../assets/icon.ico'),
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  })
  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => {
    win = undefined
  })
  await win.loadFile(index)
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => store?.close())
  app
    .whenReady()
    .then(boot)
    .catch((err) => {
      dialog.showErrorBox('知云无法启动', String(err))
      app.quit()
    })
}
