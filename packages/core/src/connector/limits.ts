import type { DatabaseSync } from 'node:sqlite'
import type { GroupMember, Room } from '@app/shared'
import type { Refused } from './wire.ts'

/** What a provider told about its limits next to an answer. */
export interface Rooms { requests: Room | null; tokens: Room | null }
/**
 * What a refusal means for the next requests.
 * limit: used up for now. credits, barred: this account can't, for the moment. key: the user has to look. gone: no such model.
 * down: a problem at the provider. large: this one request was too much, `most` is what it takes at once.
 */
export interface Rest { kind: 'limit' | 'credits' | 'key' | 'barred' | 'gone' | 'down' | 'large'; /** When it may be asked again, when the provider says so. */ until: number | null; most?: number }
type Head = (name: string) => string | null

const SECOND = 1_000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR
/** Nothing rests longer than this without being tried again. */
const LONGEST = 32 * DAY

/** "2m59.56s", "120ms", "12", an epoch, or a date: each provider writes a time its own way. */
export function timeOf(text: string | null | undefined, now: number): number | null {
  const t = text?.trim()
  if (!t) return null
  if (/^\d+(\.\d+)?$/.test(t)) { const n = Number(t); return n > 1e12 ? n : n > 1e9 ? n * SECOND : now + n * SECOND }
  const m = /^(?:(\d+(?:\.\d+)?)d)?(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/i.exec(t.replace(/\s+/g, ''))
  if (m) return now + Number(m[1] ?? 0) * DAY + Number(m[2] ?? 0) * HOUR + Number(m[3] ?? 0) * MINUTE + Number(m[4] ?? 0) * SECOND + Number(m[5] ?? 0)
  const at = Date.parse(t)
  return Number.isNaN(at) ? null : at
}

const REQUESTS = ['x-ratelimit-%-requests', 'x-ratelimit-%-requests-day', 'x-ratelimit-%-requests-hour', 'x-ratelimit-%-requests-minute', 'x-ratelimit-%', 'anthropic-ratelimit-requests-%']
const TOKENS = ['x-ratelimit-%-tokens', 'x-ratelimit-%-tokens-day', 'x-ratelimit-%-tokens-hour', 'x-ratelimit-%-tokens-minute', 'anthropic-ratelimit-tokens-%', 'anthropic-ratelimit-input-tokens-%', 'anthropic-ratelimit-output-tokens-%']
/** Reads the limits next to an answer. Of several, the one that is nearest to its end counts. */
export function roomsOf(head: Head, now = Date.now()): Rooms {
  const nearest = (names: string[]): Room | null => {
    let best: Room | null = null
    for (const n of names) {
      const [of, left] = ['limit', 'remaining'].map((w) => { const v = head(n.replace('%', w)); return v === null || !/^\d+(\.\d+)?$/.test(v.trim()) ? null : Number(v) }), until = timeOf(head(n.replace('%', 'reset')), now)
      if (of == null || left == null || of <= 0 || until === null) continue
      const room = { left, of, until: new Date(Math.min(until, now + LONGEST)).toISOString() }
      if (!best || left / of < best.left / best.of) best = room
    }
    return best
  }
  return { requests: nearest(REQUESTS), tokens: nearest(TOKENS) }
}

/** The next midnight at this place on earth. */
export function nextMidnight(zone: string, now: number): number {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const since = (at: number): number => { const [h, m, s] = clock.format(at).split(':').map(Number) as [number, number, number]; return ((h * 60 + m) * 60 + s) * SECOND }
  const guess = now - (now % SECOND) - since(now) + DAY, off = since(guess)
  // On the two days a year when the clock is changed, the guess is an hour off.
  return off > 12 * HOUR ? guess + DAY - off : guess - off
}
const nextMonth = (now: number): number => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) }

/** What a refusal says about when to come back. */
export function restOf(status: number, address: string, head: Head, raw: string, now = Date.now()): Rest | null {
  if (status === 401) return { kind: 'key', until: null }
  if (status === 402) return { kind: 'credits', until: null }
  if (status === 403) return { kind: 'barred', until: null }
  if (status === 404 || status === 410) return { kind: 'gone', until: null }
  const asked = /limit[: ]+([\d,]+)[\s\S]{0,60}?requested[: ]+([\d,]+)/i.exec(raw), n = (s: string): number => Number(s.replaceAll(',', ''))
  if (asked && n(asked[2]!) > n(asked[1]!)) return { kind: 'large', until: null, most: n(asked[1]!) }
  if (status !== 429 && status !== 498 && status !== 529) return status === 0 || status >= 500 ? { kind: 'down', until: timeOf(head('retry-after'), now) } : null
  if (head('x-should-retry') === 'false') return { kind: 'large', until: null }
  const google = new URL(address).hostname.endsWith('googleapis.com'), day = /per[ _-]?day|daily|\b[RT]PD\b|\/ ?day\b/i.test(raw), month = /per[ _-]?month|monthly|\/ ?month\b/i.test(raw)
  const midnight = (): number => nextMidnight(google ? 'America/Los_Angeles' : 'UTC', now)
  // Google adds a wait of some seconds even when the day is used up.
  if (google && day) return { kind: 'limit', until: midnight() }
  const ms = head('retry-after-ms'), said = /"retryDelay"\s*:\s*"([^"]+)"/.exec(raw)?.[1] ?? /(?:try again|retry|wait)[^.\d]{0,20}((?:\d+(?:\.\d+)?\s?(?:d|h|ms|m|s)\s?)+)\b/i.exec(raw)?.[1]
  const { requests, tokens } = roomsOf(head, now), empty = [requests, tokens].filter((r) => r && r.left <= 0).map((r) => Date.parse(r!.until))
  const until = timeOf(head('retry-after'), now) ?? (ms && /^\d+$/.test(ms) ? now + Number(ms) : null) ?? timeOf(said, now) ?? timeOf(/"X-RateLimit-Reset"\s*:\s*"?(\d+)/i.exec(raw)?.[1], now) ?? (empty.length ? Math.max(...empty) : null) ?? (day ? midnight() : month ? nextMonth(now) : null)
  return { kind: 'limit', until: until === null ? null : Math.min(Math.max(until, now + SECOND), now + LONGEST) }
}

/** How long to stay away when the provider doesn't say. Longer each time it fails again. */
const STEPS: Record<Rest['kind'], number[]> = { limit: [MINUTE, 5 * MINUTE, 15 * MINUTE, HOUR], down: [15 * SECOND, MINUTE, 5 * MINUTE, 15 * MINUTE], credits: [HOUR, 6 * HOUR, DAY], barred: [HOUR, 6 * HOUR, DAY], gone: [DAY], key: [], large: [] }
const WHY: Record<Rest['kind'], string> = {
  limit: 'Its limit is used up.', down: 'The provider has a problem right now.', credits: 'No credits are left there, or this model needs a paid plan.', barred: 'Your account there may not use it.',
  gone: 'The provider doesn\'t know this model.', key: 'The key isn\'t accepted. Check it on the page of this connection.', large: '',
}
interface Entry { until?: number; stuck?: true; why?: string; times?: number; most?: number; requests?: Room | null; tokens?: Room | null; day?: string; answers?: number }
export type Now = Pick<GroupMember, 'state' | 'why' | 'until'>

/** What the app knows about each model from its real answers: at its limit until when, how much is left, how often it answered today. It stays there after a restart. */
export class Limits {
  #db: DatabaseSync
  #all = new Map<string, Entry>()
  constructor(db: DatabaseSync) {
    this.#db = db
    db.exec('CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
    for (const { key, value } of db.prepare('SELECT key, value FROM limits').all() as { key: string; value: string }[]) this.#all.set(key, JSON.parse(value) as Entry)
  }
  #put(key: string, e: Entry): void {
    this.#all.set(key, e)
    this.#db.prepare('INSERT INTO limits VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(e))
  }
  static #place(modelId: string): string { return modelId.slice(0, modelId.indexOf('/')) }

  /** It answered, so whatever kept it away is over. */
  worked(modelId: string, rooms: Rooms | null): void {
    const e = this.#all.get(modelId), day = today(), place = Limits.#place(modelId)
    this.#put(modelId, { ...(e?.most ? { most: e.most } : {}), requests: rooms?.requests ?? null, tokens: rooms?.tokens ?? null, day, answers: (e?.day === day ? e.answers ?? 0 : 0) + 1 })
    if (this.#all.has(place)) this.#drop(place)
  }
  failed(modelId: string, refused: Refused, now = Date.now()): void {
    const { rest } = refused
    // The user's own limit says nothing about the provider.
    if (!rest || refused.limit) return
    // A wrong key and a server that can't be reached count for all its models.
    const key = rest.kind === 'key' || refused.unsent ? Limits.#place(modelId) : modelId, e = this.#all.get(key) ?? {}
    if (rest.kind === 'large') { if (rest.most) this.#put(key, { ...e, most: rest.most }); return }
    const times = (e.times ?? 0) + 1, steps = STEPS[rest.kind]
    this.#put(key, { ...e, until: undefined, stuck: undefined, ...(rest.kind === 'key' ? { stuck: true as const } : { until: rest.until ?? now + steps[Math.min(times, steps.length) - 1]! }), why: refused.unsent ? 'It can\'t be reached.' : WHY[rest.kind], times })
  }
  /** Can it take a request of this size now? */
  now(modelId: string, tokens = 0, now = Date.now()): Now {
    for (const key of [Limits.#place(modelId), modelId]) {
      const e = this.#all.get(key)
      if (e?.stuck) return { state: 'stuck', why: e.why ?? WHY.key, until: null }
      if (e?.until && e.until > now) return { state: 'resting', why: e.why ?? WHY.limit, until: new Date(e.until).toISOString() }
    }
    const e = this.#all.get(modelId)
    if (e?.requests && e.requests.left < 1 && Date.parse(e.requests.until) > now) return { state: 'resting', why: WHY.limit, until: e.requests.until }
    if (e?.tokens && e.tokens.left < Math.max(1, tokens) && Date.parse(e.tokens.until) > now) return { state: 'resting', why: tokens ? 'Too little is left of its limit for this.' : WHY.limit, until: e.tokens.until }
    return { state: 'ready', why: null, until: null }
  }
  /** What is left, as long as that is still true. */
  rooms(modelId: string, now = Date.now()): Rooms {
    const e = this.#all.get(modelId), still = (r: Room | null | undefined): Room | null => (r && Date.parse(r.until) > now ? r : null)
    return { requests: still(e?.requests), tokens: still(e?.tokens) }
  }
  /** The most it takes at once, reading and writing together. */
  most(modelId: string): number | null { return this.#all.get(modelId)?.most ?? null }
  /** Its whole limit is smaller than this request, so waiting would not help. */
  tooSmall(modelId: string, tokens: number): boolean { const e = this.#all.get(modelId); return Math.min(e?.most ?? Infinity, e?.tokens?.of ?? Infinity) < tokens }
  /** The longest conversation it can take now, answer included. */
  atOnce(modelId: string, window: number): number { const e = this.#all.get(modelId); return Math.min(window, e?.most ?? Infinity, e?.tokens?.of ?? Infinity) }
  answers(modelId: string): number { const e = this.#all.get(modelId); return e?.day === today() ? e.answers ?? 0 : 0 }

  /** The user wants it asked again. */
  wake(modelId: string): void {
    const e = this.#all.get(modelId)
    this.#drop(Limits.#place(modelId))
    if (e) this.#put(modelId, { ...(e.day ? { day: e.day, answers: e.answers ?? 0 } : {}) })
  }
  /** Another key, or gone: what was known about this connection is no longer true. */
  forget(connectionId: string): void { for (const key of [...this.#all.keys()]) if (key === `@${connectionId}` || key.startsWith(`@${connectionId}/`)) this.#drop(key) }
  #drop(key: string): void { this.#all.delete(key); this.#db.prepare('DELETE FROM limits WHERE key = ?').run(key) }
}
const today = (): string => new Date().toLocaleDateString('en-CA')
