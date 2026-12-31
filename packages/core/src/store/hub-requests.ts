import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const DAY = 86_400_000
const reserve = 3
export const isHub = (url: URL): boolean => url.protocol === 'https:' && !url.port &&
  (url.hostname === 'huggingface.co' || url.hostname.endsWith('.huggingface.co') || url.hostname.endsWith('.hf.co'))
const kind = (url: URL): string => url.pathname.startsWith('/api/') ? 'api' : url.pathname.includes('/resolve/') || url.hostname !== 'huggingface.co' ? 'resolvers' : 'pages'
const quotas = new Map<string, { until: number; left: number }>()

export class HubBreak extends Error {
  constructor(until: number) {
    const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60_000))
    super(`Hugging Face asks for a break. Again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`)
  }
}

function delay(headers: Headers): number {
  const value = headers.get('retry-after')
  if (value && /^\d+$/.test(value)) return Number(value) * 1000
  return value ? Math.max(0, Date.parse(value) - Date.now()) || 0 : 0
}

/** One budget for every shop and download, separated only by the Hub's request buckets. */
export async function hubFetch(url: URL, init: RequestInit): Promise<Response> {
  if (!isHub(url)) return fetch(url, init)
  const bucket = kind(url), now = Date.now(), limit = quotas.get(bucket)
  if (limit && limit.until > now) {
    if (limit.left <= reserve) throw new HubBreak(limit.until)
    limit.left--
  }
  const response = await fetch(url, init)
  const rate = response.headers.get('ratelimit') ?? ''
  const remaining = /\br\s*=\s*(\d+)/i.exec(rate)?.[1], reset = /\bt\s*=\s*(\d+)/i.exec(rate)?.[1]
  const received = Date.now()
  if (response.status === 429) {
    const wait = Math.max(delay(response.headers), Number(reset ?? 0) * 1000)
    const until = received + Math.min(DAY, Math.max(1000, wait || 180_000))
    quotas.set(bucket, { until, left: 0 })
    await response.body?.cancel()
    throw new HubBreak(until)
  }
  if (remaining !== undefined && reset !== undefined) {
    const until = received + Math.min(DAY, Number(reset) * 1000), previous = quotas.get(bucket)
    const left = previous && previous.until > received ? Math.min(previous.left, Number(remaining)) : Number(remaining)
    quotas.set(bucket, { until: previous && previous.until > received ? Math.min(until, previous.until) : until, left })
  }
  return response
}

export interface HubAnswer { data: Buffer; headers: Headers; notice?: string }
interface Kept { at: number; etag?: string; headers: [string, string][]; data: string }
const active = new Map<string, Promise<HubAnswer | null>>()
const swept = new Map<string, number>()

async function prune(folder: string): Promise<void> {
  if (Date.now() - (swept.get(folder) ?? 0) < 600_000) return
  swept.set(folder, Date.now())
  const files = (await readdir(folder)).filter((name) => /^[a-f0-9]{64}\.json$/.test(name))
  const entries = await Promise.all(files.map(async (name) => {
    const file = path.join(folder, name)
    const info = await stat(file).catch(() => null)
    return { file, at: info?.mtimeMs ?? 0, bytes: info?.size ?? 0 }
  }))
  let bytes = 0
  for (const [index, entry] of entries.sort((a, b) => b.at - a.at).entries()) {
    bytes += entry.bytes
    if (index >= 500 || bytes > 160e6 || Date.now() - entry.at > 7 * DAY) await rm(entry.file, { force: true }).catch(() => {})
  }
}

/** Cache bounded response bodies. Streaming downloads still use the same request budget. */
export function hubAnswer(url: string, headers: Record<string, string>, most: number, folder: string | undefined,
  load: (etag?: string) => Promise<{ data: Buffer | null; headers: Headers; unchanged: boolean }>): Promise<HubAnswer | null> {
  const key = createHash('sha256').update(JSON.stringify([url, headers, most])).digest('hex')
  const file = folder && path.join(folder, `${key}.json`), flight = file || key
  const working = active.get(flight)
  if (working) return working
  const work = (async () => {
    let saved: Kept | undefined, answer: HubAnswer | undefined
    if (file) {
      try {
        const value = JSON.parse(await readFile(file, 'utf8')) as Kept
        if (Number.isFinite(value.at) && typeof value.data === 'string' && value.data.length <= Math.ceil(most / 3) * 4 &&
          Array.isArray(value.headers) && (value.etag == null || typeof value.etag === 'string')) {
          answer = { data: Buffer.from(value.data, 'base64'), headers: new Headers(value.headers) }
          saved = value
        }
      } catch { /* Missing or damaged cache entry. */ }
    }
    if (answer && saved && Date.now() - saved.at < DAY) return answer
    let response
    try { response = await load(saved?.etag) }
    catch (e) {
      if (e instanceof HubBreak && answer) return { ...answer, notice: e.message }
      throw e
    }
    const fresh = response.unchanged ? answer : response.data && { data: response.data, headers: response.headers }
    if (!fresh) return null
    if (file && folder) {
      const temp = `${file}.${randomUUID()}.new`
      try {
        await mkdir(folder, { recursive: true })
        const values = ['etag', 'link', 'content-range', 'content-type'].flatMap((name): [string, string][] => {
          const value = fresh.headers.get(name)
          return value === null ? [] : [[name, value]]
        })
        await writeFile(temp, JSON.stringify({ at: Date.now(), etag: fresh.headers.get('etag'), data: fresh.data.toString('base64'), headers: values }))
        await rename(temp, file)
        void prune(folder).catch(() => {})
      } catch { await rm(temp, { force: true }).catch(() => {}) }
    }
    return fresh
  })().finally(() => active.delete(flight))
  active.set(flight, work)
  return work
}
