export type Repo = {
  id: number
  name: string
  description: string
  language: string
  stars: number
  forks: number
  license: string
  pushed: string
  created: string
  url: string
  topics: string[]
}
export type Query = {
  mode: 'new' | 'active' | 'search'
  text: string
  days: 7 | 30 | 90
  language: string
  sort: 'best' | 'stars' | 'updated'
  page: number
}
export type Source = 'ithome' | 'solidot' | 'hn'
export type Article = { title: string; url: string; time: number; source: Source }
export type Model = { id: string; name: string; input: number | null; output: number | null; context: number }
export type Snapshot<T> = { data: T; time: number; warning?: string }
export type Results = { items: Repo[]; total: number }
export type Library = { favorites: Repo[]; history: Repo[]; enabled: boolean }
export interface Cloud {
  search(q: Query, force: boolean): Promise<Snapshot<Results>>
  news(s: Source, force: boolean): Promise<Snapshot<Article[]>>
  models(force: boolean): Promise<Snapshot<Model[]>>
  library(): Promise<Library>
  save(r: Repo, yes: boolean): Promise<Library>
  visit(r: Repo): Promise<Library>
  historyEnabled(yes: boolean): Promise<Library>
  clearHistory(): Promise<Library>
  clearCache(): Promise<void>
  open(url: string): Promise<void>
}
