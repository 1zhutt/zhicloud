import { DatabaseSync } from 'node:sqlite'
import { modelList, parseRSS, repositories, rss, searchURL, topStories, PartialNews } from './feeds'
import type { Article, Library, Model, Query, Repo, Results, Snapshot, Source } from './types'

const minute = 60_000
const modelsURL = 'https://openrouter.ai/api/v1/models'

function rateError(until: number) {
  const seconds = Math.max(1, Math.ceil((until - Date.now()) / 1000))
  return Error('请求过于频繁，请在 ' + seconds + ' 秒后重试。')
}

export class DataService {
  private readonly db: DatabaseSync
  private readonly pending = new Map<string, Promise<Snapshot<unknown>>>()
  private readonly blocked = new Map<string, number>()
  private generation = 0
  private closed = false

  constructor(
    path: string,
    private readonly fetcher: typeof fetch,
  ) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS saved (
        seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, id INTEGER NOT NULL,
        repo TEXT NOT NULL, UNIQUE (kind,id)
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, time INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS trim_history AFTER INSERT ON saved
        WHEN NEW.kind='history' BEGIN
          DELETE FROM saved WHERE seq IN (
            SELECT seq FROM saved WHERE kind='history' ORDER BY seq DESC LIMIT -1 OFFSET 100
          );
        END;
    `)
  }

  private historyOn() {
    return this.db.prepare("SELECT value FROM settings WHERE key='history'").get()?.value !== 0
  }

  library(): Library {
    const list = this.db.prepare('SELECT repo FROM saved WHERE kind=? ORDER BY seq DESC')
    const read = (kind: string): Repo[] => list.all(kind).map((row) => JSON.parse(String(row.repo)))
    return { favorites: read('favorite'), history: read('history'), enabled: this.historyOn() }
  }

  private put(kind: 'favorite' | 'history', repo: Repo) {
    if (
      !Number.isSafeInteger(repo.id) ||
      repo.id <= 0 ||
      typeof repo.name !== 'string' ||
      !Array.isArray(repo.topics) ||
      repo.url !== 'https://github.com/' + repo.name
    ) {
      throw Error('项目资料不完整，请重新获取。')
    }
    this.db
      .prepare('INSERT OR REPLACE INTO saved(kind,id,repo) VALUES (?,?,?)')
      .run(kind, repo.id, JSON.stringify(repo))
  }

  save(repo: Repo, yes: boolean): Library {
    if (yes) this.put('favorite', repo)
    else this.db.prepare("DELETE FROM saved WHERE kind='favorite' AND id=?").run(repo.id)
    return this.library()
  }

  visit(repo: Repo): Library {
    if (this.historyOn()) this.put('history', repo)
    return this.library()
  }

  historyEnabled(yes: boolean): Library {
    this.db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES ('history',?)").run(yes ? 1 : 0)
    return this.library()
  }

  clearHistory(): Library {
    this.db.exec("DELETE FROM saved WHERE kind='history'")
    return this.library()
  }

  clearCache(): void {
    this.generation++
    this.pending.clear()
    this.db.exec('DELETE FROM cache')
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.generation++
    this.db.close()
  }

  private async cached<T>(
    key: string,
    minutes: number,
    force: boolean,
    load: (signal: AbortSignal) => Promise<T>,
  ): Promise<Snapshot<T>> {
    const inProgress = this.pending.get(key)
    if (inProgress) return inProgress as Promise<Snapshot<T>>
    const row = this.db.prepare('SELECT time,data FROM cache WHERE key=?').get(key)
    const cached: Snapshot<T> | undefined = row && {
      time: Number(row.time),
      data: JSON.parse(String(row.data)),
    }
    if (!force && cached && Date.now() - cached.time < minutes * minute) return cached

    // Clearing the cache while a request runs must also invalidate its pending write.
    const generation = this.generation
    const task = load(AbortSignal.timeout(15_000))
      .then(
        (data) => {
          const time = Date.now()
          if (this.generation === generation) {
            this.db
              .prepare('INSERT OR REPLACE INTO cache(key,time,data) VALUES(?,?,?)')
              .run(key, time, JSON.stringify(data))
            this.db.exec(`DELETE FROM cache WHERE key IN (
          SELECT key FROM cache WHERE key LIKE 'github:%'
          ORDER BY time DESC, rowid DESC LIMIT -1 OFFSET 150
        )`)
          }
          return { time, data }
        },
        (error) => {
          if (!cached) throw error
          return { ...cached, warning: error.message + ' 正在显示上次获取的内容。' }
        },
      )
      .finally(() => {
        if (this.generation === generation) this.pending.delete(key)
      })
    this.pending.set(key, task)
    return task
  }

  private async request(url: string, signal: AbortSignal): Promise<string> {
    const host = new URL(url).host
    const until = this.blocked.get(host) ?? 0
    if (until > Date.now()) throw rateError(until)
    const networkError = () =>
      Error(signal.aborted ? '连接超时，请稍后重试。' : '无法连接数据源，请检查网络或系统代理。')
    let res: Response
    try {
      signal.throwIfAborted()
      res = await this.fetcher(url, { signal, credentials: 'omit', cache: 'no-store' })
    } catch {
      throw networkError()
    }
    const retry = res.headers.get('retry-after')
    const exhausted = res.headers.get('x-ratelimit-remaining') === '0'
    if (res.status === 429 || res.status === 403 || exhausted || (!res.ok && retry)) {
      const after = retry && (/^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry))
      const reset = exhausted ? Number(res.headers.get('x-ratelimit-reset')) * 1000 : 0
      const next = Math.max(after || 0, reset || 0, this.blocked.get(host) ?? 0)
      const deadline = next > Date.now() ? next : Date.now() + minute
      this.blocked.set(host, deadline)
      if (!res.ok) throw rateError(deadline)
    }
    if (res.status === 422) throw Error('无法执行搜索，请检查关键词、限定条件和页码。')
    if (!res.ok) throw Error('数据源返回 HTTP ' + res.status + '，请稍后重试。')
    try {
      return await res.text()
    } catch {
      throw networkError()
    }
  }

  private async json(url: string, signal: AbortSignal): Promise<unknown> {
    const body = await this.request(url, signal)
    try {
      return JSON.parse(body)
    } catch {
      throw Error('数据源返回的内容无法识别，请稍后重试。')
    }
  }

  async search(query: Query, force: boolean): Promise<Snapshot<Results>> {
    const url = searchURL(query)
    // A rolling board must still have a usable offline copy after the date changes.
    const key =
      query.mode === 'search' ? url : JSON.stringify([query.mode, query.days, query.language, query.page])
    return this.cached('github:' + key, 5, force, async (signal) =>
      repositories(await this.json(url, signal)),
    )
  }

  async news(source: Source, force: boolean): Promise<Snapshot<Article[]>> {
    if (source === 'hn') {
      try {
        return await this.cached(source, 15, force, (signal) => topStories((url) => this.json(url, signal)))
      } catch (error) {
        if (error instanceof PartialNews) {
          return { data: error.articles, time: Date.now(), warning: error.message + ' 可稍后刷新。' }
        }
        throw error
      }
    }
    if (source !== 'ithome' && source !== 'solidot') throw Error('请选择有效的资讯来源。')
    return this.cached(source, 15, force, async (signal) =>
      parseRSS(source, await this.request(rss[source], signal)),
    )
  }

  async models(force: boolean): Promise<Snapshot<Model[]>> {
    return this.cached(modelsURL, 60, force, async (signal) => modelList(await this.json(modelsURL, signal)))
  }
}
