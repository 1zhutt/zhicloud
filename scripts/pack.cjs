const { readFile, rm, stat } = require('node:fs/promises')
const { join } = require('node:path')

exports.beforePack = async () => {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('请在 Windows 上使用 x64 版 Node.js 构建安装包。')
  }
  // Electron 首次加载时会按锁定的版本准备本机运行时。
  require('electron')
  const version = await readFile(join(__dirname, '../node_modules/electron/dist/version'), 'utf8')
  if (version.trim() !== require('electron/package.json').version) {
    throw new Error('本机 Electron 版本不匹配，请运行 npm ci 后重新打包。')
  }
}

exports.afterPack = async ({ appOutDir }) => {
  // 自定义 electronDist 会保留原发行版的示例和版本文件。
  await rm(join(appOutDir, 'resources/default_app.asar'), { force: true })
  await rm(join(appOutDir, 'version'), { force: true })
  for (const name of ['LICENSE.electron.txt', 'LICENSES.chromium.html', 'THIRD-PARTY-NOTICES.txt']) {
    const file = await stat(join(appOutDir, name))
    if (!file.isFile() || !file.size) throw new Error(`安装包缺少许可内容 ${name}`)
  }
}
