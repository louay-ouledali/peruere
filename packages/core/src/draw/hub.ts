import { randomUUID } from 'node:crypto'
import { createHash } from 'node:crypto'
import type { DrawOfferFile } from '@app/shared'
import type { DownloadFile } from '../store/downloads.ts'
import { Unreachable } from '../store/remote.ts'
import { object, repoId, strings, words } from './recipes.ts'

export const HUB = 'https://huggingface.co'
export const PICTURE = 5e6
export const hubHost = (url: URL): boolean => url.protocol === 'https:' && !url.port && !url.username && !url.password &&
  (url.hostname === 'huggingface.co' || url.hostname.endsWith('.huggingface.co') || url.hostname.endsWith('.hf.co'))
export interface Asks {
  json: (url: string) => Promise<unknown>
  bytes: (url: string, most: number) => Promise<Buffer | null>
  page?: (url: string) => Promise<{ data: unknown; next: string | null; notice?: string }>
  range?: (file: DownloadFile, offset: number, length: number) => Promise<Buffer>
  text?: (url: string, most: number) => Promise<string | null>
}
export const namedLicense = (card: Record<string, unknown>, tags: string[]): string => {
  const name = words(card.license, 100) || tags.find((t) => t.startsWith('license:'))?.slice(8) || ''
  return /^(other|unknown|none|unspecified|unlicensed)$/i.test(name) ? words(card.license_name, 100) : words(name, 100)
}
export const isGated = (row: Record<string, unknown>): boolean => row.private === true || (row.gated === true || typeof row.gated === 'string' && row.gated !== '' && row.gated !== 'false')
export const filePath = (v: unknown): v is string => typeof v === 'string' && v.length <= 350 && v.split('/').every((p) => !!p && p !== '.' && p !== '..' && !/[\\:?#\p{Cc}]/u.test(p))
export const atRevision = (repo: string, sha: string, file: string): string => `${HUB}/${repo}/resolve/${sha}/${file.split('/').map(encodeURIComponent).join('/')}`
export function filesOf(repo: string, value: unknown) {
  const m = object(value), sha = m.sha
  if (!repoId(repo) || typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha) || !Array.isArray(m.siblings)) return []
  return m.siblings.map(object).flatMap((f) => {
    const source = f.rfilename, lfs = object(f.lfs), bytes = lfs.size ?? f.size, sha256 = lfs.sha256
    if (!filePath(source) || typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes <= 0) return []
    return [{ source, bytes, sha256: typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256) ? sha256 : null, url: atRevision(repo, sha, source) }]
  })
}
/** Pictures that explain something, not what a model draws. */
const EXPLAINS = /arch|diagram|pipeline|comparison|compare|leaderboard|logo|badge|chart|benchmark|score|graph|icon|workflow|screenshot|node|metric|loss|framework|dmd|elo\b|quality|alignment|preference|variants|v1-1-to|eval|plot|stats|results?\b/i
export function picturesOf(files: ReturnType<typeof filesOf>): string[] {
  const all = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.source) && f.bytes > 2_000 && f.bytes <= PICTURE).sort((a, b) => a.bytes - b.bytes)
  const drawn = all.filter((f) => !EXPLAINS.test(f.source)), large = drawn.filter((f) => f.bytes >= 40_000)
  return [...large, ...drawn.filter((f) => f.bytes < 40_000)].slice(0, 6).map((f) => f.url)
}
/** The pictures in the text of a page, as far as they lie with the page itself. */
export function picturesIn(readme: string, repo: string): string[] {
  const found = [...readme.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img[^>]+?src\s*=\s*["']([^"']+)/gi)].map((m) => (m[1] ?? m[2])!)
  return [...new Set(found.flatMap((src) => {
    try {
      const url = new URL(src, `${HUB}/${repo}/resolve/main/`)
      url.pathname = url.pathname.replace(/^(\/[^/]+\/[^/]+)\/blob\//, '$1/resolve/')
      return hubHost(url) && /\.(png|jpe?g|webp)$/i.test(url.pathname) && !EXPLAINS.test(url.pathname) ? [url.href] : []
    } catch { return [] }
  }))].slice(0, 4)
}
/** Read the publisher's card as text only. Paths and file sizes still come from the revision's file list. */
export async function cardText(ask: Asks, repo: string, value: unknown): Promise<string> {
  const sha = object(value).sha
  if (!ask.text || !repoId(repo) || typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha)) return ''
  return await ask.text(atRevision(repo, sha, 'README.md'), 96_000) ?? ''
}
export function describedBy(readme: string): string {
  const description = /^#{1,4}\s+(?:description|about(?: this (?:LoRA|model))?|model overview)\s*\r?\n+([^#\r\n][^\r\n]*)/im.exec(readme)?.[1]
  return words(description?.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1'), 240)
}
export function lineage(card: Record<string, unknown>, tags: string[]): string[] {
  const bases = typeof card.base_model === 'string' ? [card.base_model] : strings(card.base_model)
  return [...new Set([...bases, ...tags.flatMap((t) => t.startsWith('base_model:') ? [t.split(':').at(-1)!] : [])].filter(repoId))]
}
type Route = { query: URLSearchParams; cursor?: string; buffer?: Record<string, unknown>[]; ended?: boolean; notice?: string }
interface Browse { key: string; at: number; routes: Route[]; seen: Set<string> }
export class HubPages {
  #kept = new Map<string, Browse>()
  private readonly ask: Asks
  constructor(ask: Asks) { this.ask = ask;}

  async #read(route: Route): Promise<Route> {
    const params = new URLSearchParams(route.query)
    if (route.cursor) params.set('cursor', route.cursor)
    const url = `${HUB}/api/models?${params}`
    const { data, next, notice } = this.ask.page ? await this.ask.page(url) : { data: await this.ask.json(url), next: null, notice: undefined }
    if (!Array.isArray(data)) throw new Error('Hugging Face returned a list the app could not read.')
    const cursor = next && next !== route.cursor && next.length <= 3_900 ? next : undefined
    return { ...route, cursor, buffer: data.map(object), ended: !cursor, notice }
  }

  async page(key: string, queries: URLSearchParams[], next?: string, score?: (row: Record<string, unknown>) => number, seen: string[] = [], reserve = 0, same?: (repo: string) => string) {
    const before = next ? this.#kept.get(next) : { key, at: Date.now(), routes: queries.map((query): Route => ({ query })), seen: new Set(seen) }
    if (!before || before.key !== key || Date.now() - before.at > 15 * 60_000) throw new Error('Start the search again.')
    const state: Browse = { ...before, routes: before.routes.map((r) => ({ ...r, buffer: r.buffer?.slice() })), seen: new Set(before.seen) }
    const rows: Record<string, unknown>[] = []
    const add = (row: Record<string, unknown>): void => {
      if (!repoId(row.id) || state.seen.has(row.id.toLowerCase())) return
      state.seen.add(row.id.toLowerCase())
      if (score && same && score(row) < 0) return
      // A name without a slash can't be a page, so both lists fit into one.
      const name = same?.(row.id)
      if (name && state.seen.has(name)) return
      if (name) state.seen.add(name)
      rows.push(row)
    }
    const pending = state.routes.filter((r) => !r.buffer?.length && !r.ended).slice(0, 2)
    const result = await Promise.all(pending.map((r) => this.#read(r)))
    if (score) for (const route of result) route.buffer?.sort((a, b) => score(b) - score(a))
    state.routes = state.routes.map((r) => pending.includes(r) ? result[pending.indexOf(r)]! : r)
    // Move the routes just read to the back so other bases are queried on later pages.
    state.routes = [...state.routes.filter((r) => !result.includes(r)), ...result]
    while (rows.length < 12 - (next ? 0 : reserve)) {
      const ready = state.routes.filter((r) => r.buffer?.length)
      if (!ready.length) break
      const best = score ? ready.reduce((a, b) => score(b.buffer![0]!) > score(a.buffer![0]!) ? b : a) : ready[0]!
      add(best.buffer!.shift()!)
    }
    state.routes = state.routes.filter((r) => r.buffer?.length || !r.ended)
    const token = state.routes.length ? randomUUID() : null
    if (token) {
      if (this.#kept.size >= 100) this.#kept.delete(this.#kept.keys().next().value!)
      this.#kept.set(token, state)
    }
    return { rows, next: token, notice: result.find((r) => r.notice)?.notice }
  }
}

export const queryOf = (filters: string[], text: string, sort: string): URLSearchParams => new URLSearchParams([
  ...filters.map((filter): [string, string] => ['filter', filter]), ...(text ? [['search', text] as [string, string]] : []),
  ['sort', sort], ['direction', '-1'], ['limit', '12'], ['full', 'true'], ['cardData', 'true'],
])

/** The list can name files without publishing sizes or a pinned revision. */
export function offeredFiles(row: Record<string, unknown>, accepts: (name: string) => boolean): DrawOfferFile[] {
  return Array.isArray(row.siblings) ? row.siblings.map(object).flatMap((f) => {
    const name = f.rfilename, size = object(f.lfs).size ?? f.size
    if (!filePath(name) || !accepts(name)) return []
    return [{ id: fileId(name), name, bytes: typeof size === 'number' && Number.isSafeInteger(size) && size > 0 ? size : 0 }]
  }) : []
}
export const fileId = (name: string): string => createHash('sha256').update(name).digest('hex').slice(0, 32)
export const detailUrl = (repo: string): string => `${HUB}/api/models/${repo}?blobs=true`

let looking = 0
const waiting: (() => void)[] = []
export async function preview(ask: Asks, read: () => Promise<string | string[] | undefined>): Promise<string | null> {
  if (looking >= 4) await new Promise<void>((resolve) => waiting.push(resolve))
  else looking++
  try {
    let b: Buffer | null = null
    for (const url of [await read() ?? []].flat().slice(0, 3)) if ((b = await ask.bytes(url, PICTURE).catch((e: unknown) => { if (e instanceof Unreachable) throw e; return null }))) break
    if (!b) return null
    const type = b.length > 8 && b.readUInt32BE(0) === 0x89504e47 ? 'image/png'
      : b.length > 3 && b[0] === 255 && b[1] === 216 && b[2] === 255 ? 'image/jpeg'
      : b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null
    return type ? `data:${type};base64,${b.toString('base64')}` : null
  } finally {
    const next = waiting.shift()
    if (next) next()
    else looking--
  }
}
