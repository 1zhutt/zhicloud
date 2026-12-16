import type { Cloud, Query, Repo, Library, Snapshot, Results, Model, Source, Article } from './types.js'
import { estimate, quantity } from './cost.mjs'
declare global {
  interface Window {
    cloud: Cloud
  }
}
const api = window.cloud
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const content = el('content'),
  tools = el('tools'),
  status = el('status'),
  input = el<HTMLInputElement>('query')
const svg: Record<string, string> = {
  compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M16 8l-3 6-5 2 3-6z',
  paper: 'M5 3h16v16q0 2-2 2H5q-3 0-3-3V8h3zm0 5v10m4-11h8m-8 5h8m-8 5h5',
  chart: 'M3 4v16h18M8 15v-3m5 3V5m5 10V9',
  bookmark: 'M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1z',
  gear: 'M10 2h4l1 3 3 1 3 3-1 3 1 3-3 3-3 1-1 3h-4l-1-3-3-1-3-3 1-3-1-3 3-3 3-1z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0m-2 6 6 6',
  refresh: 'M21 10a9 9 0 1 0-2 8M21 4v6h-6',
  star: 'M12 2l3 6.4 7 1-5 5 1.2 7L12 18l-6.2 3.4L7 14.4l-5-5 7-1z',
  link: 'M9 5H4v15h15v-5M11 13 21 3M13 3h8v8',
  fork: 'M6 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 1 0 0 5v2q0 3 6 3t6-3V7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 1 0 0 5m-6 5v5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5',
  box: 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10',
}
function icon(k: string) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + svg[k] + '"/></svg>'
}
document.querySelectorAll<HTMLElement>('i[data-icon]').forEach((i) => (i.outerHTML = icon(i.dataset.icon!)))
function e(t: unknown) {
  return String(t)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
function fmt(n: number) {
  return n.toLocaleString('en-US')
}
function date(s: string | number, time = false) {
  const d = new Date(s)
  if (!s || !Number.isFinite(+d)) return '时间未知'
  return d.toLocaleDateString('zh-CN') + (time ? ' ' + d.toTimeString().slice(0, 5) : '')
}
function message(err: unknown) {
  return String(err).split('Error: ').at(-1) || '请求失败，请重试'
}
let timer = 0
function notify(t: string) {
  const box = el('toast')
  box.textContent = t
  box.hidden = false
  clearTimeout(timer)
  timer = window.setTimeout(() => (box.hidden = true), 2500)
}
window.addEventListener('unhandledrejection', (ev) => notify(message(ev.reason)))
function btn(action: string, text: string, cl = '', disabled = false) {
  return (
    '<button data-act="' +
    e(action) +
    '" class="' +
    cl +
    '" ' +
    (disabled ? 'disabled' : '') +
    '>' +
    text +
    '</button>'
  )
}
function tabs(entries: Record<string, string>, active: string) {
  return (
    '<div class="tabs">' +
    Object.entries(entries)
      .map(([id, n]) => btn('tab:' + id, e(n), active === id ? 'chosen' : ''))
      .join('') +
    '</div>'
  )
}
function select(id: string, label: string, values: Record<string, string>, value: string | number) {
  return (
    '<select id="' +
    id +
    '" aria-label="' +
    label +
    '">' +
    Object.entries(values)
      .map(
        ([k, n]) =>
          '<option value="' +
          e(k) +
          '" ' +
          (k === String(value) ? 'selected' : '') +
          '>' +
          e(n) +
          '</option>',
      )
      .join('') +
    '</select>'
  )
}
const pages = {
  discover: ['开源探索', '搜索公开仓库，发现值得关注的项目'],
  news: ['技术资讯', '跟进国内外技术动态，点击标题阅读原文'],
  prices: ['模型费用', '用同一组 Token 用量，比较不同模型的费用'],
  library: ['收藏与历史', '保存在这台电脑上的项目和阅读记录'],
  settings: ['设置', '管理本机数据与隐私'],
}
type Page = keyof typeof pages
let page: Page = 'discover',
  seq = 0,
  lib: Library = { favorites: [], history: [], enabled: true }
let q: Query = { mode: 'new', text: '', days: 30, page: 1, sort: 'best', language: '' }
let shelf: 'favorites' | 'history' = 'favorites',
  source: Source = 'ithome'
let found: Snapshot<Results> | undefined,
  articles: Article[] = [],
  models: Model[] = []
const sources = { ithome: 'IT之家', solidot: 'Solidot', hn: 'Hacker News' }
const languages = [
  'Python',
  'TypeScript',
  'JavaScript',
  'Go',
  'Rust',
  'C++',
  'Java',
  'C#',
  'Swift',
  'Kotlin',
  'PHP',
  'C',
  'Dart',
  'Shell',
  'Vue',
]
let current: Repo[] = [],
  selected: Repo | undefined,
  remembered = 0,
  oldScroll = 0
function switchPage(to: Page) {
  if (page === 'discover') oldScroll = el('rows')?.scrollTop || 0
  page = to
  document
    .querySelectorAll<HTMLElement>('[data-page]')
    .forEach((b) => b.setAttribute('aria-current', String(b.dataset.page === to)))
  const [title, subtitle] = pages[page]
  el('title').textContent = title
  el('subtitle').textContent = subtitle
  el('search').hidden = to !== 'discover'
  document.body.dataset.page = to
  load()
}
function toolbar() {
  let text = ''
  const refresh = btn('refresh', icon('refresh') + '刷新', 'refresh')
  if (page === 'discover') {
    const modes: Record<string, string> = { new: '新项目榜', active: '活跃项目榜' }
    if (q.text) modes.search = '搜索结果'
    const period =
      q.mode === 'search'
        ? select('sort', '排序', { best: '最相关', stars: 'Star 最多', updated: '最近更新' }, q.sort)
        : select('days', '统计范围', { 7: '近 7 天', 30: '近 30 天', 90: '近 90 天' }, q.days)
    text =
      tabs(modes, q.mode) +
      '<div class="controls">' +
      select(
        'language',
        '编程语言',
        { '': '全部语言', ...Object.fromEntries(languages.map((l) => [l, l])) },
        q.language,
      ) +
      period +
      refresh +
      '</div>'
  } else if (page === 'news') text = tabs(sources, source) + refresh
  else if (page === 'prices') text = '<strong>OpenRouter · 文本模型</strong>' + refresh
  else if (page === 'library')
    text =
      tabs(
        { favorites: '我的收藏  ' + lib.favorites.length, history: '浏览历史  ' + lib.history.length },
        shelf,
      ) + (shelf === 'history' ? btn('clear', '清空历史', '', !lib.history.length) : '')
  tools.innerHTML = text
  tools.hidden = !text
}
function empty(t: string, action = '') {
  return '<div class="empty">' + icon('box') + '<p>' + e(t) + '</p>' + action + '</div>'
}
function stamp(s: Snapshot<unknown>, label: string) {
  status.innerHTML =
    '<span>' +
    e(label) +
    '</span><span>获取于 ' +
    date(s.time, true) +
    '</span>' +
    (s.warning ? '<p class="warn">' + e(s.warning) + '</p>' : '')
}
async function load(force = false) {
  const ticket = ++seq
  content.scrollTop = 0
  toolbar()
  status.innerHTML = ''
  content.innerHTML = '<div class="loading" role="status"><i></i>正在获取数据…</div>'
  try {
    if (page === 'discover') {
      const r = await api.search({ ...q }, force)
      if (seq !== ticket) return
      found = r
      const caption =
        q.mode === 'search'
          ? '“' + q.text + '” · ' + fmt(r.data.total) + ' 个匹配项目'
          : '近 ' + q.days + ' 天' + (q.mode === 'new' ? '创建' : '有推送') + ' · 按累计 Star 排序'
      stamp(r, caption)
      showRepos(r.data.items)
    } else if (page === 'news') {
      const r = await api.news(source, force)
      if (seq !== ticket) return
      articles = r.data
      stamp(r, sources[source] + ' · ' + articles.length + ' 条资讯')
      content.innerHTML = articles.length
        ? '<div class="panel feed">' +
          articles
            .map((a, i) =>
              btn(
                'read:' + i,
                '<small>' +
                  date(a.time, true) +
                  '</small><b>' +
                  e(a.title) +
                  '</b><span>' +
                  e(new URL(a.url).hostname) +
                  '</span>' +
                  icon('link'),
              ),
            )
            .join('') +
          '</div>'
        : empty('暂时没有新资讯')
    } else if (page === 'prices') {
      const r = await api.models(force)
      if (seq !== ticket) return
      models = r.data
      stamp(r, models.length + ' 个模型 · 美元 / 百万 Token')
      prices()
    } else {
      const r = await api.library()
      if (seq !== ticket) return
      lib = r
      toolbar()
      if (page === 'library') showRepos(lib[shelf])
      else settings()
    }
  } catch (error) {
    if (seq !== ticket) return
    content.innerHTML = empty(message(error), btn('refresh', '重试', 'primary'))
  }
}
function showRepos(rows: Repo[]) {
  current = rows
  if (!rows.length) {
    content.innerHTML = empty(
      page === 'discover'
        ? '没有找到项目，请调整关键词或语言。'
        : shelf === 'favorites'
          ? '还没有收藏。打开项目详情，点击「收藏到本机」。'
          : lib.enabled
            ? '打开项目详情后，最近浏览的项目会出现在这里。'
            : '历史记录已关闭。',
      page === 'library' ? btn('explore', '去探索', 'primary') : '',
    )
    return
  }
  const discover = page === 'discover'
  selected = (discover ? rows.find((r) => r.id === remembered) : undefined) || rows[0]
  const max = discover ? Math.min(50, Math.ceil((found?.data.total || 0) / 20)) : 1
  const list = rows
    .map((r, i) => {
      const [owner, name] = r.name.split('/')
      return btn(
        'pick:' + i,
        '<span class="rank">' +
          String(i + 1 + (discover ? (q.page - 1) * 20 : 0)).padStart(2, '0') +
          '</span><span class="repo"><strong><em>' +
          e(owner) +
          ' / </em>' +
          e(name) +
          '</strong><span>' +
          e(r.description || '暂无简介') +
          '</span><small><i class="dot" data-lang="' +
          e(r.language) +
          '"></i>' +
          e(r.language || '未标注') +
          '<span>推送于 ' +
          date(r.pushed) +
          '</span></small></span><span class="stars">' +
          icon('star') +
          fmt(r.stars) +
          '</span>',
        'row',
      )
    })
    .join('')
  const pager = discover
    ? '<footer>' +
      btn('prev', '上一页', '', q.page === 1) +
      '<span>第 ' +
      q.page +
      ' / ' +
      Math.max(q.page, max) +
      ' 页</span>' +
      btn('next', '下一页', '', q.page >= max) +
      '</footer>'
    : ''
  content.innerHTML =
    '<div class="columns" id="split"><div class="panel list"><div id="rows">' +
    list +
    '</div>' +
    pager +
    '</div><aside class="panel" id="detail"></aside></div>'
  el('rows').scrollTop = discover ? oldScroll : 0
  detail()
}
function detail() {
  if (!selected) return
  const r = selected
  const [owner, name] = r.name.split('/')
  const saved = lib.favorites.some((v) => v.id === r.id)
  document
    .querySelectorAll('.row')
    .forEach((node, i) => node.setAttribute('aria-pressed', String(r.id === current[i].id)))
  el('detail').innerHTML =
    btn('back', '‹ 返回列表', 'back') +
    '<div class="identity"><span class="avatar">' +
    e(name.slice(0, 1).toUpperCase()) +
    '</span><div><small>' +
    e(owner) +
    '</small><h2>' +
    e(name) +
    '</h2></div></div><div class="actions">' +
    btn('open', '打开 GitHub ' + icon('link'), 'primary') +
    btn('save', icon('bookmark') + (saved ? '取消收藏' : '收藏到本机'), saved ? 'saved' : '') +
    '</div><p class="desc">' +
    e(r.description || '该项目暂未提供简介。') +
    '</p><div class="tags">' +
    r.topics
      .slice(0, 7)
      .map((t) => '<span>' + e(t) + '</span>')
      .join('') +
    '</div><div class="stats"><div>' +
    icon('star') +
    fmt(r.stars) +
    ' <small>Stars</small></div><div>' +
    icon('fork') +
    fmt(r.forks) +
    ' <small>Forks</small></div></div><dl>' +
    [
      ['主要语言', r.language || '未标注'],
      ['开源许可', r.license || '未标注'],
      ['创建时间', date(r.created)],
      ['最近推送', date(r.pushed, true)],
    ]
      .map(([n, v]) => '<div><dt>' + n + '</dt><dd>' + e(v) + '</dd></div>')
      .join('') +
    '</dl>'
}
let modelIds: string[] = [],
  term = '',
  usage = ['10000', '2000']
const money = (n: number | null) =>
  n === null
    ? '暂无报价'
    : '$' + (n > 0 && n < 1e-8 ? n.toExponential(3) : n.toLocaleString('en-US', { maximumFractionDigits: 8 }))
function prices() {
  modelIds = modelIds.filter((id) => models.some((m) => m.id === id))
  content.innerHTML =
    '<div class="columns"><div class="panel list"><input type="search" id="filter" placeholder="按模型名称或 ID 筛选" aria-label="筛选模型" value="' +
    e(term) +
    '"><div class="rates"><b>选择模型</b><span>输入</span><span>输出</span></div><div id="rows"></div></div><aside class="panel calculator"><h2>费用估算</h2><p>选择最多 3 个模型，比较同一用量下的费用。</p><div class="numbers">' +
    usage
      .map(
        (v, i) =>
          '<label>' +
          (i ? '输出' : '输入') +
          ' Token<input inputmode="numeric" id="amount' +
          i +
          '" value="' +
          e(v) +
          '"></label>',
      )
      .join('') +
    '</div><div id="totals"></div><small>仅估算文本输入与输出。图片、缓存和工具调用等附加费用另计。不会发起付费请求。</small></aside></div>'
  el('filter').oninput = (ev) => {
    term = (ev.target as HTMLInputElement).value
    rateList()
  }
  usage.forEach(
    (_, i) =>
      (el('amount' + i).oninput = (ev) => {
        usage[i] = (ev.target as HTMLInputElement).value
        totals()
      }),
  )
  rateList()
  totals()
}
function rateList() {
  const rows = el('rows'),
    offset = rows.scrollTop
  rows.innerHTML =
    models
      .map((m, i) => {
        if (!(m.name + ' ' + m.id).toLowerCase().includes(term.toLowerCase().trim())) return ''
        const yes = modelIds.includes(m.id)
        return btn(
          'model:' + i,
          '<span><b>' +
            (yes ? '✓ ' : '') +
            e(m.name) +
            '</b><small>' +
            e(m.id) +
            '</small></span><span>' +
            money(m.input) +
            '</span><span>' +
            money(m.output) +
            '</span>',
          yes ? 'rates checked' : 'rates',
        )
      })
      .join('') || empty('没有符合条件的模型')
  rows.scrollTop = offset
}
function totals() {
  const [a, b] = usage.map(quantity)
  if (a === null || b === null) {
    el('totals').innerHTML = '<p class="warn">请输入有效的非负整数 Token 数量。</p>'
    return
  }
  const costs = modelIds
    .map((id) => models.find((m) => m.id === id)!)
    .map((m) => ({ m, usd: estimate(a, b, m.input, m.output) }))
  costs.sort((x, y) => (x.usd ?? Infinity) - (y.usd ?? Infinity))
  el('totals').innerHTML =
    costs
      .map(
        ({ m, usd }) =>
          '<div class="cost"><div>' +
          e(m.name) +
          btn('model:' + models.indexOf(m), '移除') +
          '</div><strong>' +
          money(usd) +
          '</strong><small>输入 ' +
          money(estimate(a, 0, m.input, 0)) +
          ' · 输出 ' +
          money(estimate(0, b, 0, m.output)) +
          '</small></div>',
      )
      .join('') || '<p>从列表中选择模型即可查看估算。</p>'
}
function settings() {
  content.innerHTML =
    '<div class="panel prefs">' +
    [
      [
        '记录浏览历史',
        '仅在本机保存最近 100 个打开的项目。',
        btn('history', lib.enabled ? '已开启 · 关闭' : '已关闭 · 开启', lib.enabled ? 'saved' : ''),
      ],
      [
        '浏览历史',
        '当前记录 ' + lib.history.length + ' 项，清空后仍保留收藏。',
        btn('clear', '清空历史', '', !lib.history.length),
      ],
      ['本机缓存', '删除已缓存的项目、资讯和报价，保留收藏与历史。', btn('cache', '清除缓存')],
      ['知云 0.1.0', '查询词会发送给 GitHub。资讯和报价直接来自对应站点。收藏及用量输入仅在本机处理。', ''],
    ]
      .map(
        ([n, t, action]) => '<section><div><h3>' + n + '</h3><p>' + t + '</p></div>' + action + '</section>',
      )
      .join('') +
    '</div>'
}
function search(reset = false) {
  const text = reset ? '' : input.value.trim()
  input.value = text
  el('reset').hidden = !text
  q = { ...q, mode: text ? 'search' : 'new', text, page: 1, sort: 'best', language: text ? q.language : '' }
  oldScroll = remembered = 0
  load()
}
input.oninput = () => (el('reset').hidden = !input.value && !q.text)
el('reset').onclick = () => search(true)
el('search').onsubmit = (event) => {
  event.preventDefault()
  search()
}
tools.onchange = (event) => {
  const t = event.target as HTMLSelectElement
  if (t.id === 'days') q.days = Number(t.value) as Query['days']
  if (t.id === 'language') q.language = t.value
  if (t.id === 'sort') q.sort = t.value as Query['sort']
  q.page = 1
  oldScroll = remembered = 0
  load()
}
function back() {
  el('split')?.classList.remove('expanded')
  document.querySelector<HTMLElement>('.row[aria-pressed=true]')?.focus()
}
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && el('split')?.classList.contains('expanded')) back()
  if (event.ctrlKey && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    if (page !== 'discover') switchPage('discover')
    input.focus()
    input.select()
  }
})
const confirmBox = el<HTMLDialogElement>('confirm')
confirmBox.onclose = async () => {
  if (confirmBox.returnValue !== 'ok') return
  lib = await api.clearHistory()
  notify('浏览历史已清空')
  load()
}
document.addEventListener('click', async (event) => {
  const b = (event.target as Element).closest('button')
  if (!b) return
  if (b.dataset.page) {
    switchPage(b.dataset.page as Page)
    return
  }
  const [action, key] = (b.dataset.act || '').split(':')
  const index = Number(key)
  switch (action) {
    case 'tab':
      if (page === 'discover') {
        q.mode = key as Query['mode']
        q.page = 1
        oldScroll = remembered = 0
        input.value = q.mode === 'search' ? q.text : ''
        el('reset').hidden = !input.value
      } else if (page === 'news') source = key as Source
      else shelf = key as typeof shelf
      load()
      break
    case 'prev':
    case 'next':
      q.page += action === 'prev' ? -1 : 1
      oldScroll = remembered = 0
      load()
      break
    case 'refresh':
      if (page === 'discover') oldScroll = el('rows')?.scrollTop || 0
      load(true)
      break
    case 'pick':
      selected = current[index]
      if (page === 'discover') remembered = selected.id
      el('split').classList.add('expanded')
      detail()
      el('detail').scrollTop = 0
      if (matchMedia('(max-width: 950px)').matches)
        document.querySelector<HTMLButtonElement>('.back')?.focus()
      lib = await api.visit(selected)
      if (page === 'library') toolbar()
      break
    case 'back':
      back()
      break
    case 'save': {
      if (!selected) return
      const add = !lib.favorites.some((v) => v.id === selected!.id)
      b.disabled = true
      try {
        lib = await api.save(selected, add)
      } finally {
        b.disabled = false
      }
      notify(add ? '已收藏到本机' : '已取消收藏')
      if (page === 'library') {
        toolbar()
        if (shelf === 'favorites') {
          showRepos(lib.favorites)
          break
        }
      }
      if (el('detail')) detail()
      break
    }
    case 'open':
      if (selected) {
        const r = selected
        lib = await api.visit(r)
        if (page === 'library') toolbar()
        await api.open(r.url)
      }
      break
    case 'read':
      await api.open(articles[index].url)
      break
    case 'model': {
      const id = models[index].id
      if (modelIds.includes(id)) modelIds = modelIds.filter((x) => x !== id)
      else if (modelIds.length < 3) modelIds.push(id)
      else {
        notify('最多同时比较 3 个模型，请先移除一个。')
        break
      }
      rateList()
      totals()
      break
    }
    case 'explore':
      switchPage('discover')
      break
    case 'history':
      lib = await api.historyEnabled(!lib.enabled)
      settings()
      break
    case 'clear':
      confirmBox.returnValue = ''
      confirmBox.showModal()
      break
    case 'cache':
      await api.clearCache()
      found = undefined
      notify('缓存已清除')
      break
  }
})
try {
  lib = await api.library()
} catch (err) {
  notify(message(err))
}
switchPage('discover')
