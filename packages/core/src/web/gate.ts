import { http } from '../util/http.ts'
import { Refused, USER_AGENT } from './net.ts'
import type { Keep } from './keep.ts'

/** What a service asks of whoever uses it. */
export interface Rules { /** At least this long between two requests, in ms. */ gap: number; /** At the same time. */ atOnce: number; /** In one day. */ perDay?: number; /** In any 60 seconds. Services with the same `group` share it. */ perMinute?: number; group?: string; ms: number }
export interface Reply { status: number; text: string; retryAfter: string | null }
export type Fetch = (url: string, o: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'PROPFIND' | 'REPORT'; headers: Record<string, string>; body?: unknown; signal: AbortSignal }) => Promise<Reply>
/** Never follows a redirect, so a key and the words of a search go to the one address and nowhere else. */
export const straight: Fetch = async (url, o) => { const r = await http(url, o); return { status: r.status, text: await r.text(8 * 2 ** 20), retryAfter: r.header('retry-after') } }

const MINUTE = 60_000
/** A service that says no is left alone. Nothing here tries to get around it. */
export class Resting extends Refused {}

/** The one door to a service: keeps its rules, and lets it rest when it refuses, is too slow or wants to see a human. */
export class Gate {
  readonly id: string
  #rules: Rules
  #keep: Keep
  #fetch: Fetch
  #changed: () => void
  #minute: number[]
  #running = 0
  #next = 0
  #queue: (() => void)[] = []
  #slow = 0
  #falls = 0
  until = 0
  why = ''
  constructor(id: string, rules: Rules, keep: Keep, fetch: Fetch, changed: () => void, /** When this group was asked, shared by its gates. */ minute: number[] = []) { this.#minute = minute; this.id = id; this.#rules = rules; this.#keep = keep; this.#fetch = fetch; this.#changed = changed }

  get resting(): boolean { return this.until > Date.now() }
  /** Again on duty, for example because the user entered a key. */
  wake(): void { this.until = 0; this.#falls = 0; this.#slow = 0 }
  /** `why` goes to the log of the program, never with the words of a question. */
  rest(why: string, ms?: number): void {
    // Most often it was only too quick, so it begins with ten seconds. Each time in a row it gets longer, up to an hour.
    const long = ms ?? Math.min(60 * MINUTE, 10_000 * 6 ** this.#falls++)
    this.until = Date.now() + Math.min(24 * 60 * MINUTE, long)
    this.why = why
    console.error(`web: ${this.id} rests for ${Math.round(long / 1_000)} s, ${why}`)
    this.#changed()
  }

  /** `about`: the question is about a page of somebody else. When that page can't be had, it says nothing about the service, which goes on. */
  async ask(url: string, o: { headers?: Record<string, string>; body?: unknown; signal?: AbortSignal; about?: boolean; ms?: number } = {}): Promise<string> {
    const { perDay } = this.#rules, ms = o.ms ?? this.#rules.ms
    if (this.resting) throw new Resting('This service is resting.')
    if (perDay && this.#keep.count(this.id, 0) >= perDay) { this.rest('asked often enough today', untilTomorrow()); throw new Resting('This service was asked often enough today.') }
    if (this.#full()) throw new Resting('This service was asked often enough for this minute.')
    await this.#turn(o.signal)
    try {
      // Whoever waited in line may find it resting by now.
      if (this.resting) throw new Resting('This service is resting.')
      if (this.#full()) throw new Resting('This service was asked often enough for this minute.')
      this.#minute.push(Date.now())
      if (perDay) this.#keep.count(this.id)
      const limit = AbortSignal.timeout(ms), signal = o.signal ? AbortSignal.any([o.signal, limit]) : limit
      let r: Reply
      try { r = await this.#fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...o.headers }, body: o.body, signal }) } catch (e) {
        o.signal?.throwIfAborted()
        if (!o.about && ++this.#slow >= 2) { this.#slow = 0; this.rest('no answer twice') }
        throw new Refused(limit.aborted ? 'This service took too long.' : 'This service could not be reached.', { cause: e })
      }
      if (!o.about) this.#slow = 0
      if (o.about && r.status !== 200 && ![401, 402, 429, 503].includes(r.status)) throw new Refused('This page could not be had there.')
      // 432 and 433 are what Tavily says when the free questions of a month are used up.
      if (r.status === 402 || r.status === 432 || r.status === 433) { this.rest('it asks for payment or credits', 60 * MINUTE); throw new Resting('This service asks for payment or credits.') }
      if (r.status === 429 || r.status === 503 || r.status === 403 || r.status === 401) { this.rest(r.status === 429 ? 'it was asked too quickly or too often' : r.status === 401 ? 'it does not accept the key' : `it said ${r.status}`, wait(r.retryAfter)); throw new Resting('This service said no for now.') }
      if (r.status !== 200) { this.rest(`it said ${r.status}`); throw new Refused(`This service answered with an error (${r.status}).`) }
      // A page for humans instead of an answer is most often a test. It is not solved, it counts as a no.
      if (/^\s*<(?:!doctype|html)/i.test(r.text)) { this.rest('it wants to see a human', 30 * MINUTE); throw new Resting('This service wants to see a human.') }
      return r.text
    } finally { this.#running--; this.#queue.shift()?.() }
  }
  #full(): boolean {
    const { perMinute } = this.#rules, from = Date.now() - MINUTE
    while (this.#minute.length && this.#minute[0]! <= from) this.#minute.shift()
    return !!perMinute && this.#minute.length >= perMinute
  }
  /** Milliseconds until it can be asked again, 0 for now. */
  get wait(): number { return Math.max(0, this.until - Date.now(), this.#full() ? this.#minute[0]! + MINUTE - Date.now() : 0) }
  /** It answered properly, not only with a status. */
  good(): void { this.#falls = 0 }

  async #turn(signal?: AbortSignal): Promise<void> {
    while (this.#running >= this.#rules.atOnce) {
      await new Promise<void>((resolve, reject) => {
        const go = (): void => { signal?.removeEventListener('abort', stop); resolve() }
        const stop = (): void => { this.#queue = this.#queue.filter((q) => q !== go); reject(signal!.reason as Error) }
        if (signal?.aborted) return reject(signal.reason as Error)
        signal?.addEventListener('abort', stop, { once: true })
        this.#queue.push(go)
      })
    }
    this.#running++
    const now = Date.now(), at = Math.max(now, this.#next)
    this.#next = at + this.#rules.gap
    try { if (at > now) await new Promise((r) => setTimeout(r, at - now)); signal?.throwIfAborted() } catch (e) { this.#running--; this.#queue.shift()?.(); throw e }
  }
}
function wait(text: string | null): number | undefined {
  if (!text) return undefined
  const s = Number(text), ms = Number.isFinite(s) ? s * 1_000 : Date.parse(text) - Date.now()
  return ms > 0 ? Math.max(5_000, ms) : undefined
}
/** The days are counted in world time. */
const untilTomorrow = (): number => 86_400_000 - (Date.now() % 86_400_000)
