// Live network check for an isolated profile. No changes to the default library.
const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const assert = require('node:assert/strict')
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zhicloud-check-'))
const exe = process.argv[2]
async function run() {
  const app = await _electron.launch({
    executablePath: exe || require('electron'),
    args: [...(exe ? [] : ['.']), '--user-data-dir=' + profile],
    timeout: 30000,
  })
  try {
    const page = await app.firstWindow()
    page.on('pageerror', (err) => console.error(err.message))
    await page.waitForLoadState('domcontentloaded')
    console.log('window', await page.title(), await app.evaluate(({ app }) => app.getPath('userData')))
    await page.waitForSelector('.row,.empty', { timeout: 25000 })
    console.log('home', (await page.locator('#content').innerText()).slice(0, 150))
    if (process.env.CAPTURE_DIR)
      await page.screenshot({ path: path.join(process.env.CAPTURE_DIR, 'home.png') })
    const tests = await page.evaluate(async () => {
      const calls = {
        ithome: window.cloud.news('ithome', false),
        solidot: window.cloud.news('solidot', false),
        hn: window.cloud.news('hn', false),
        prices: window.cloud.models(false),
        search: window.cloud.search(
          { text: 'topic:rag', mode: 'search', days: 30, language: 'Python', sort: 'updated', page: 1 },
          false,
        ),
      }
      return Promise.all(
        Object.entries(calls).map(async ([name, p]) => {
          try {
            const { data } = await p
            const list = data.items || data
            return [name, list.length, list[0]?.name || list[0]?.title]
          } catch (err) {
            return [name, 0, err.message]
          }
        }),
      )
    })
    console.log(tests)
    assert.ok(tests.every((t) => t[1] > 0))
  } finally {
    await app.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
