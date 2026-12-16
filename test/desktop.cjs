const { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zhicloud-ui-'))
const exe = process.argv[2],
  captures = process.env.CAPTURE_DIR
async function session(task) {
  const app = await _electron.launch({
    executablePath: exe || require('electron'),
    args: [...(exe ? [] : ['.']), '--user-data-dir=' + profile],
    timeout: 30000,
  })
  const errors = []
  try {
    const p = await app.firstWindow()
    p.setDefaultTimeout(24000)
    p.on('pageerror', (err) => errors.push(err.message))
    await p.waitForLoadState('domcontentloaded')
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)
    assert.equal(await p.title(), '知云')
    await p.waitForSelector('.row,.empty')
    await task(p, app)
    assert.deepEqual(errors, [])
  } finally {
    await app.close()
  }
}
async function shot(p, name) {
  if (captures) await p.screenshot({ path: path.join(captures, name + '.png'), scale: 'css' })
}
async function test() {
  let saved
  await session(async (p, app) => {
    if (!(await p.locator('.row').count())) throw Error(await p.innerText('#content'))
    assert.equal(await p.locator('.row').count(), 20)
    await shot(p, 'explore')
    await p.locator('.row').nth(1).click()
    saved = await p.innerText('#detail h2')
    await p.click('[data-act=save]')
    await p.waitForSelector('.saved')
    await p.click('[data-page=library]')
    await p.waitForSelector('.row')
    assert.equal(await p.innerText('#detail h2'), saved)
    await p.click('[data-act="tab:history"]')
    await p.waitForSelector('.row')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(850, 650))
    await p.locator('.row').first().click()
    await p.waitForSelector('.back')
    await p.keyboard.press('Escape')
    await p.waitForSelector('.row')
    console.log('Favorites, history and narrow view passed')
    await p.click('[data-page=settings]')
    await p.click('[data-act=history]')
    await p.waitForSelector('[data-act=history]:not(.saved)')
    await p.click('[data-act=clear]')
    await p.click('[value=ok]')
    await p.waitForSelector('[data-act=clear]:disabled')
    console.log('Settings and history cleared')
  })
  await session(async (p) => {
    await p.click('[data-page=library]')
    await p.waitForSelector('.row')
    assert.equal(await p.innerText('#detail h2'), saved)
    const lib = await p.evaluate(() => window.cloud.library())
    assert.equal(lib.enabled, false)
    assert.equal(lib.history.length, 0)
    console.log('Restart passed')
    await p.click('[data-page=prices]')
    await p.waitForSelector('button.rates')
    await p.fill('#filter', 'gpt')
    for (let i = 0; i < 4; i++) await p.locator('button.rates').nth(i).click()
    assert.equal(await p.locator('.cost').count(), 3)
    await shot(p, 'models')
    await p.fill('#amount0', '-1')
    assert.match(await p.innerText('#totals'), /非负整数/)
    await p.click('[data-page=news]')
    await p.waitForSelector('.feed button')
    await shot(p, 'news')
    await p.keyboard.press('Control+k')
    await p.fill('#query', 'topic:rag')
    await p.press('#query', 'Enter')
    await p.waitForSelector('.row')
    await p.selectOption('#language', 'Python')
    await p.waitForSelector('.row')
    assert.match(await p.locator('.row').first().innerText(), /Python/)
    await p.click('[data-act=next]')
    await p.waitForSelector('.row')
    assert.match(await p.innerText('footer'), /第 2 /)
    await p.click('#reset')
    await p.waitForSelector('.row')
    assert.equal(await p.locator('#language').inputValue(), '')
    console.log('Prices, news, search, language, pagination and reset passed')
  })
}
test().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
