import type { Fetch } from '../web/gate.ts'
import { USER_AGENT } from '../web/net.ts'
import { Gone, SaidNo, type Brought, type Item, type Key, type Line } from './line.ts'

/** The YouTube Data API v3, read in its public description, revision 20261222. It has no library, and only this one address. */
const HOST = 'https://youtube.googleapis.com/youtube/v3/'
const object = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}), word = (v: unknown, most = 300): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, most) : undefined)
const ID = /^[\w-]{11}$/
/** Titles come with the signs of a web page in them. */
const plain = (t: string | undefined): string | undefined => t?.replace(/&(amp|lt|gt|quot|#39);/g, (_, n: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': '\'' })[n]!)
/** PT1H2M3S as 1:02:03. */
export function lengthOf(t: string | undefined): string | undefined {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(t ?? '')
  if (!m) return undefined
  const [d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0)) as [number, number, number, number], hours = d * 24 + h, two = (n: number): string => String(n).padStart(2, '0')
  return hours ? `${hours}:${two(min)}:${two(s)}` : `${min}:${two(s)}`
}

export class YouTube implements Line {
  #fetch: Fetch
  #key: Key
  constructor(key: Key, fetch: Fetch) { this.#key = key; this.#fetch = fetch }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async call(action: string, input: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    if (action === 'search_videos') {
      const all = await this.#ask('search', { part: 'snippet', type: 'video', maxResults: '8', q: input['text']! }, signal)
      return { items: all.flatMap((x) => { const id = word(object(x['id'])['videoId']); return id && ID.test(id) ? [this.#item(id, object(x['snippet']))] : [] }) }
    }
    if (action !== 'about_video' || !ID.test(input['item'] ?? '')) throw new SaidNo('YouTube can\'t do that.')
    const [v] = await this.#ask('videos', { part: 'snippet,contentDetails,statistics', id: input['item']! }, signal)
    if (!v) throw new SaidNo('This video is gone or private.')
    const s = object(v['snippet']), item = this.#item(input['item']!, s), views = Number(object(v['statistics'])['viewCount']), length = lengthOf(word(object(v['contentDetails'])['duration']))
    return { items: [{ ...item, text: [length && `Length ${length}`, views > 0 && `${views.toLocaleString('en-US')} views`, plain(word(s['description'], 6_000))].filter(Boolean).join('\n') }] }
  }
  #item(id: string, s: Record<string, unknown>): Item {
    const by = plain(word(s['channelTitle'])), date = word(s['publishedAt'])?.slice(0, 10), text = plain(word(s['description']))
    return { id, title: plain(word(s['title'])) ?? 'A video', address: `https://www.youtube.com/watch?v=${id}`, ...(by ? { by } : {}), ...(date ? { date } : {}), ...(text ? { text } : {}) }
  }
  /** The key stands in the head, so it is in no address that somebody writes down. */
  async #ask(what: string, query: Record<string, string>, signal: AbortSignal): Promise<Record<string, unknown>[]> {
    const r = await this.#fetch(`${HOST}${what}?${new URLSearchParams(query)}`, { headers: { 'user-agent': USER_AGENT, accept: 'application/json', 'x-goog-api-key': await this.#key() }, signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) })
    let said: Record<string, unknown>
    try { said = object(JSON.parse(r.text)) } catch { said = {} }
    if (r.status === 200) return Array.isArray(said['items']) ? said['items'].map(object) : []
    const why = JSON.stringify(said['error'] ?? '')
    if (/quotaExceeded|rateLimitExceeded|RATE_LIMIT/.test(why)) throw new SaidNo('The searches of this key are used up for today. YouTube gives new ones tomorrow.')
    if (/accessNotConfigured|SERVICE_DISABLED/.test(why)) throw new Gone('This key is right, but “YouTube Data API v3” is not turned on in its project at Google.')
    if (r.status === 400 || r.status === 401 || r.status === 403) throw new Gone('Google does not accept this key.')
    throw new Error(`YouTube answered with an error (${r.status}).`)
  }
}
