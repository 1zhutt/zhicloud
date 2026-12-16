import { XMLParser } from 'fast-xml-parser'
import type { Article, Model, Query, Repo, Results, Source } from './types'

export const rss = {
  ithome: 'https://www.ithome.com/rss/',
  solidot: 'https://www.solidot.org/index.rss',
}
const hackerNews = 'https://hacker-news.firebaseio.com/v0/'
const invalid = '数据源返回的内容无法识别，请稍后重试。'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function searchURL(query: Query): string {
  const { mode, page, days, sort } = query
  if (
    !positive(page) ||
    page > 50 ||
    ![7, 30, 90].includes(days) ||
    !['new', 'active', 'search'].includes(mode) ||
    !['best', 'stars', 'updated'].includes(sort)
  ) {
    throw Error('搜索条件有误，请检查天数或页码。')
  }
  const language = text(query.language)
  let phrase = text(query.text)
  if (mode !== 'search') {
    const date = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
    phrase = (mode === 'new' ? 'created:>=' : 'pushed:>=') + date
  }
  if (language) phrase = (phrase + ' language:"' + language.replace(/"/g, '') + '"').trim()
  if (!phrase) throw Error('请输入搜索内容或选择榜单。')
  const url = new URL('https://api.github.com/search/repositories')
  url.searchParams.set('q', phrase)
  if (mode !== 'search' || sort !== 'best') {
    url.searchParams.set('sort', mode === 'search' ? sort : 'stars')
    url.searchParams.set('order', 'desc')
  }
  url.searchParams.set('per_page', '20')
  url.searchParams.set('page', String(page))
  return url.href
}

export function repositories(json: unknown): Results {
  const { items, total_count } = record(json)
  if (!Array.isArray(items)) throw Error(invalid)
  const repos: Repo[] = []
  for (const value of items) {
    const r = record(value)
    const name = text(r.full_name)
    if (!positive(r.id) || !/^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/.test(name)) continue
    const license = record(r.license)
    const code = text(license.spdx_id)
    repos.push({
      id: r.id,
      name,
      description: text(r.description),
      language: text(r.language),
      stars: positive(r.stargazers_count) ? r.stargazers_count : 0,
      forks: positive(r.forks_count) ? r.forks_count : 0,
      license: code && code !== 'NOASSERTION' ? code : text(license.name),
      created: text(r.created_at),
      pushed: text(r.pushed_at),
      url: 'https://github.com/' + name,
      topics: Array.isArray(r.topics) ? r.topics.map(text).filter(Boolean) : [],
    })
  }
  if (items.length && !repos.length) throw Error(invalid)
  return { items: repos, total: positive(total_count) ? total_count : repos.length }
}

// Shift the decimal exponent before converting to a number to avoid
// introducing extra rounding digits when moving from per-token prices.
function perMillion(value: unknown): number | null {
  const raw = typeof value === 'number' ? String(value) : text(value)
  const match = /^(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(raw)
  if (!match) return null
  const price = Number(match[1] + 'e' + (6 + Number(match[2] ?? 0)))
  return Number.isFinite(price) ? price : null
}

export function modelList(json: unknown): Model[] {
  const { data } = record(json)
  if (!Array.isArray(data)) throw Error(invalid)
  const models: Model[] = []
  for (const value of data) {
    const m = record(value)
    const id = text(m.id)
    const arch = record(m.architecture)
    const [input, output] = text(arch.modality).split('->')
    const hasText = (list: unknown, fallback: string) =>
      Array.isArray(list) ? list.includes('text') : !fallback || fallback.split('+').includes('text')
    if (!id || !hasText(arch.input_modalities, input) || !hasText(arch.output_modalities, output)) continue
    const price = record(m.pricing)
    models.push({
      id,
      name: text(m.name) || id,
      input: perMillion(price.prompt),
      output: perMillion(price.completion),
      context: positive(m.context_length) ? m.context_length : 0,
    })
  }
  if (data.length && !models.length) throw Error(invalid)
  return models
}

function webLink(value: unknown, base?: string): string {
  const link = text(value)
  if (!link) return ''
  try {
    const url = new URL(link, base)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return ''
    return url.href
  } catch {
    return ''
  }
}

function distinct(articles: Article[]): Article[] {
  const seen = new Set<string>()
  return articles.filter(({ url, title }) => {
    if (!url || !title || seen.has(url)) return false
    seen.add(url)
    return true
  })
}

export function parseRSS(source: Exclude<Source, 'hn'>, xml: string): Article[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error(invalid)
  let feed
  try {
    feed = new XMLParser({ parseTagValue: false, removeNSPrefix: true }).parse(xml)
  } catch {
    throw Error(invalid)
  }
  const channel = feed?.rss?.channel ?? feed?.RDF
  if (!channel) throw Error(invalid)
  const items: unknown[] = Array.isArray(channel.item) ? channel.item : channel.item ? [channel.item] : []
  const articles = distinct(
    items.map((value) => {
      const item = record(value)
      const time = Date.parse(text(item.pubDate) || text(item.date))
      return {
        source,
        title: text(item.title),
        url: webLink(item.link, rss[source]),
        time: Number.isFinite(time) ? time : 0,
      }
    }),
  )
  if (items.length && !articles.length) throw Error(invalid)
  return articles
}

export class PartialNews extends Error {
  constructor(readonly articles: Article[]) {
    super('部分资讯获取失败。')
  }
}

export async function topStories(get: (url: string) => Promise<unknown>): Promise<Article[]> {
  const top = await get(hackerNews + 'topstories.json')
  if (!Array.isArray(top)) throw Error(invalid)
  const ids = top.filter(positive).slice(0, 20)
  const stories: Article[] = []
  let failure: unknown
  // Bound the simultaneous requests while preserving the order of the list.
  for (let i = 0; i < ids.length; i += 5) {
    const batch = await Promise.allSettled(
      ids.slice(i, i + 5).map(async (id) => {
        const item = record(await get(hackerNews + 'item/' + id + '.json'))
        if (item.deleted || item.dead || !text(item.title)) return
        return {
          source: 'hn' as const,
          title: text(item.title),
          url: webLink(item.url) || 'https://news.ycombinator.com/item?id=' + id,
          time: positive(item.time) ? item.time * 1000 : 0,
        }
      }),
    )
    for (const result of batch) {
      if (result.status === 'rejected') failure = result.reason
      else if (result.value) stories.push(result.value)
    }
  }
  if (top.length && !stories.length) throw failure ?? Error(invalid)
  if (failure) throw new PartialNews(distinct(stories))
  return distinct(stories)
}
