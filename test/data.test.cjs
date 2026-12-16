const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { DataService } = require('../build/data.js')

const query = { mode: 'new', text: '', days: 30, language: '', sort: 'best', page: 1 }
const raw = {
  id: 42,
  full_name: 'org/demo',
  description: null,
  language: 'C++',
  stargazers_count: 45,
  forks_count: 5,
  license: { spdx_id: 'MIT' },
  topics: ['web'],
}
const success = () => Response.json({ total_count: 1200, items: [raw] })
function open(t, fetcher, path = ':memory:') {
  const service = new DataService(path, fetcher)
  t.after(() => service.close())
  return service
}

test('榜单按创建或推送时间过滤，搜索保留 GitHub 语法和语言', async (t) => {
  const calls = []
  const service = open(t, async (url) => {
    calls.push(new URL(url))
    return success()
  })
  const result = await service.search(query, false)
  assert.equal(result.data.items[0].name, 'org/demo')
  assert.equal(result.data.items[0].url, 'https://github.com/org/demo')
  assert.equal(result.data.items[0].stars, 45)
  assert.equal(result.data.total, 1200)
  await service.search({ ...query, mode: 'active', days: 7 }, false)
  await service.search(
    { ...query, mode: 'search', text: 'topic:rag', language: 'C++', sort: 'updated', page: 2 },
    false,
  )
  const [fresh, active, search] = calls.map((url) => url.searchParams)
  const since = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
  assert.ok(fresh.get('q').includes('created:>=' + since(30)))
  assert.ok(active.get('q').includes('pushed:>=' + since(7)))
  assert.equal(fresh.get('sort'), 'stars')
  assert.match(search.get('q'), /topic:rag language:"?C\+\+"?/)
  assert.equal(search.get('sort'), 'updated')
  assert.equal(search.get('per_page'), '20')
  assert.equal(search.get('page'), '2')
})

test('收藏与历史去重、禁用、重启与分别清理', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'zhicloud-test-'))
  const path = join(dir, 'test.db')
  let reopened
  t.after(() => {
    reopened?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const service = new DataService(path, success)
  try {
    assert.deepEqual(service.library(), { favorites: [], history: [], enabled: true })
    const repo = (await service.search(query, false)).data.items[0]
    service.save(repo, true)
    service.save(repo, true)
    for (let id = 1; id <= 101; id++) service.visit({ ...repo, id })
    const history = service.visit(repo).history
    assert.equal(history.length, 100)
    assert.equal(history[0].id, 42)
    assert.equal(history[1].id, 101)
    assert.equal(history.at(-1).id, 2)
    service.historyEnabled(false)
    assert.deepEqual(service.visit({ ...repo, id: 102 }).history, history)
  } finally {
    service.close()
  }
  reopened = new DataService(path, async () => {
    throw Error('offline')
  })
  assert.equal(reopened.library().enabled, false)
  assert.equal(reopened.library().history.length, 100)
  assert.equal((await reopened.search(query, false)).warning, undefined)
  reopened.clearCache()
  await assert.rejects(reopened.search(query, false), /网络|连接/)
  assert.equal(reopened.library().history.length, 100)
  const library = reopened.clearHistory()
  assert.equal(library.history.length, 0)
  assert.equal(library.favorites.length, 1)
  assert.equal(reopened.save(library.favorites[0], false).favorites.length, 0)
})

test('相同请求合并，五分钟内复用，过期或手动刷新失败保留上次时间', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1, 10) })
  let count = 0
  const service = open(t, async () => (++count === 1 ? success() : new Response('', { status: 503 })))
  const [first] = await Promise.all([service.search(query, false), service.search(query, false)])
  t.mock.timers.tick(299999)
  assert.deepEqual(await service.search(query, false), first)
  assert.equal(count, 1)
  t.mock.timers.tick(1)
  const stale = await service.search(query, false)
  assert.equal(stale.time, first.time)
  assert.deepEqual(stale.data, first.data)
  assert.match(stale.warning, /503/)
  assert.ok((await service.search(query, true)).warning)
  assert.equal(count, 3)
})

test('GitHub 限流时其他查询和强制刷新都遵守重试时间', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) })
  let count = 0
  const service = open(t, async () =>
    ++count === 1 ? new Response('', { status: 429, headers: { 'retry-after': '10' } }) : success(),
  )
  await assert.rejects(service.search(query, false), /限流|频繁/)
  await assert.rejects(service.search({ ...query, page: 2 }, true), /限流|频繁/)
  assert.equal(count, 1)
  t.mock.timers.tick(10001)
  assert.equal((await service.search(query, true)).data.items.length, 1)
})

test('RSS 清理重复和危险链接，保留缺失日期，单个源故障不影响其他源', async (t) => {
  const rss =
    '<rss><channel><item><title><![CDATA[甲 & 乙]]></title><link>https://a.cn/1</link></item>' +
    '<item><title>重复</title><link>https://a.cn/1</link></item>' +
    '<item><title>无效</title><link>javascript:bad</link></item>' +
    '<item><title>丙 &amp; 丁</title><link>https://a.cn/2</link><pubDate>Fri, 06 Mar 2026 08:00:00 GMT</pubDate></item></channel></rss>'
  const service = open(t, async (url) => {
    if (String(url).includes('solidot')) return new Response('<html>error</html>')
    return new Response(rss)
  })
  await assert.rejects(service.news('solidot', false))
  const { data } = await service.news('ithome', false)
  assert.equal(data.length, 2)
  assert.equal(data[0].title, '甲 & 乙')
  assert.equal(data[0].time, 0)
  assert.equal(data[1].title, '丙 & 丁')
  assert.equal(data[1].time, Date.UTC(2026, 2, 6, 8))
})

test('Hacker News 即使部分详情失败仍能打开讨论页', async (t) => {
  const service = open(t, async (url) => {
    if (String(url).includes('topstories')) return Response.json([1, 2])
    if (String(url).includes('/item/1.')) return Response.json({ title: '讨论', id: 1, time: 1700000000 })
    throw Error('offline')
  })
  const { data, warning } = await service.news('hn', false)
  assert.match(warning, /部分资讯/)
  assert.deepEqual(data, [
    { title: '讨论', url: 'https://news.ycombinator.com/item?id=1', time: 1700000000000, source: 'hn' },
  ])
})

test('资讯部分失败时保留完整快照', async (t) => {
  let partial = false
  const service = open(t, async (url) => {
    if (url.includes('topstories')) return Response.json([1, 2])
    if (partial && url.includes('/item/2.')) throw Error('offline')
    return Response.json({ title: '新闻', time: 1700000000 })
  })
  const full = await service.news('hn', false)
  partial = true
  const fallback = await service.news('hn', true)
  assert.equal(fallback.data.length, 2)
  assert.equal(fallback.time, full.time)
  assert.match(fallback.warning, /上次获取/)
})

test('模型每百万 Token 的美元单价区分免费、缺失和动态定价，排除非文本模型', async (t) => {
  const service = open(t, async () =>
    Response.json({
      data: [
        { id: 'a', pricing: { prompt: '0.000002', completion: '8e-6' } },
        { id: 'b', pricing: { prompt: '0', completion: '' } },
        { id: 'c', pricing: { prompt: '-1', completion: null } },
        { id: 'd', architecture: { output_modalities: ['image'] } },
      ],
    }),
  )
  const { data } = await service.models(false)
  assert.deepEqual(
    data.map((m) => [m.id, m.input, m.output]),
    [
      ['a', 2, 8],
      ['b', 0, null],
      ['c', null, null],
    ],
  )
})

test('跨天断网仍能读取同一榜单，不能误用其他时间范围的记录', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) })
  let offline = false
  const service = open(t, async () => {
    if (offline) throw Error('offline')
    return success()
  })
  const first = await service.search(query, false)
  t.mock.timers.tick(86_400_000)
  offline = true
  const stale = await service.search(query, false)
  assert.equal(stale.time, first.time)
  assert.match(stale.warning, /上次/)
  await assert.rejects(service.search({ ...query, days: 90 }, false), /网络|连接/)
})

test('资讯与模型报价分别缓存十五分钟与一小时', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) })
  const service = open(t, async (url) =>
    String(url).includes('openrouter')
      ? Response.json({ data: [{ id: 'x' }] })
      : new Response('<rss><channel><item><title>消息</title><link>/item</link></item></channel></rss>'),
  )
  const news = () => service.news('solidot', false)
  const models = () => service.models(false)
  const first = await news()
  const prices = await models()
  t.mock.timers.tick(15 * 60_000 - 1)
  assert.deepEqual(await news(), first)
  t.mock.timers.tick(1)
  assert.equal((await news()).time, Date.now())
  t.mock.timers.tick(45 * 60_000 - 1)
  assert.deepEqual(await models(), prices)
  t.mock.timers.tick(1)
  assert.equal((await models()).time, Date.now())
})

test('清缓存时正在传输的结果无法写回缓存', async (t) => {
  let finish
  let count = 0
  const service = open(t, async () => {
    if (++count === 1)
      return new Promise((resolve) => {
        finish = resolve
      })
    return Response.json({ total_count: 0, items: [] })
  })
  const first = service.search(query, false)
  service.clearCache()
  const second = await service.search(query, false)
  finish(success())
  await first
  assert.equal(second.data.total, 0)
  assert.deepEqual(await service.search(query, false), second)
  assert.equal(count, 2)
})
