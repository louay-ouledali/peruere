import { videoIn } from '@app/shared'
import type { DatabaseSync } from 'node:sqlite'
import type { WebMoney, WebStatus, WebTry, WebWeather } from '@app/shared'
import { openSafe, type Safe } from '../connector/keys.ts'
import { best, isCommon } from './passages.ts'
import { Gate, straight, type Fetch } from './gate.ts'
import { FRESH, Keep } from './keep.ts'
import { decode, Net, Refused, webAddress, type NetOptions } from './net.ts'
import { readFeed, type Item } from './feeds.ts'
import { readPage, siteOf, type Page } from './page.ts'
import { moneyIn, moneyName } from './names.ts'
import { details, spots, type Details, type Spot } from './places.ts'
import { soon, WebPictures } from './pictures.ts'
import { copyOf, languageOf, SOURCES, wikiPage, wikiPhotos, type Asking, type Hit, type Shot, type Source, type What, type WikiPage } from './services.ts'
import { list, text as words } from './shape.ts'
import { Ended, giveBack, renew, signIn, type Asked, type Signed } from './signin.ts'
import { clock, forecast } from './sky.ts'
import { byDate, names, wantsNew, weak } from './order.ts'
import type { Where } from './where.ts'

export interface WebOptions {
  db: DatabaseSync
  folder: string
  onChange?: (s: WebStatus) => void
  /** Reads a PDF in the locked reader of `files/`. */
  pdf?: (data: Buffer, signal?: AbortSignal) => Promise<string[]>
  net?: NetOptions
  fetch?: Fetch
  most?: number
  /** The longest rest of all services that a question waits for, in ms. */
  breath?: number
  /** For the tests: shortens the waiting while the user signs in. */
  second?: number
}
interface Saved { on?: boolean; key?: string; address?: string; /** What signing in brought, locked like a key. */ signed?: string; /** Asked without an account, because the user chose that. */ bare?: boolean }
interface Signing { service: string; stop: AbortController; asked?: Asked }
export interface Found extends Hit { score: number; from: string[]; page?: Page }
/** Who was asked and what was opened, for the line under the answer. */
export interface Trail { asked: Set<string>; opened: Set<string>; /** Searches and pages kept from before this moment don't count. */ since?: number }
export interface Search { hits: Found[]; /** The whole web could not be asked just now, so this is less than it could be. */ note?: string; /** Nobody connected a search of the whole web, so only open sources were asked. */ open?: true }

export interface Video { id: string; title: string; channel?: string }
export { videoIn } from '@app/shared'
/** The same page under its different spellings. */
export function same(address: string): string {
  try {
    const u = new URL(address)
    for (const k of [...u.searchParams.keys()]) if (/^(?:utm_|fbclid|gclid|dclid|msclkid|yclid|ref$|ref_src$|mc_|igshid|_hs|mkt_tok|cmpid$|spm$)/i.test(k)) u.searchParams.delete(k)
    const host = u.hostname.replace(/^(?:www|m|amp|mobile)\./, '').replace(/^wikipedia\.org$/, 'en.wikipedia.org'), path = u.pathname.replace(/\/(?:amp|index\.html?)?$/, '')
    return `${host}${host.endsWith('.wikipedia.org') ? path.toLowerCase() : path}${u.search}`
  } catch { return address }
}
const PER_SITE = 2
/** So many collections are asked at the same time for one question. */
const AT_ONCE = 6
/** The address of the user's own server, tidied up. */
function addressOf(text: string): string {
  const t = text.trim(), u = URL.canParse(t) ? new URL(t) : null
  if (!u || !/^https?:$/.test(u.protocol)) throw new Error('Write the whole address, such as http://localhost:8080')
  return u.href.replace(/\/$/, '')
}
/** An Ollama that is not signed in says where to do it. Only pages of Ollama itself are opened. */
function signInAt(said: string): { signIn?: string } { try { const { signin_url: at } = JSON.parse(said) as { signin_url?: unknown }; return typeof at === 'string' && at.startsWith('https://ollama.com/') ? { signIn: at } : {} } catch { return {} } }
/** What a failed test means for the user, and what helps. */
function wrong(s: Source, status: number, local: boolean): string {
  if (local) return status === 401 || status === 403 ? 'Ollama runs on your computer, but it is not signed in.' : status === 402 ? 'Ollama is signed in, but its search needs credits or a plan there. A free account is not enough.' : status === 0 ? 'Ollama does not run on your computer right now. Start it, or use a key.' : status === 404 ? 'This Ollama is too old to search. Update it, or use a key.' : `Ollama could not search just now (${status}). Try it again in a moment, or use a key.`
  if (s.needs === 'address') return status === 0 ? 'No server answered at this address. Check that it runs and that the address is right.' : 'A server answered, but not in the way that is needed. In its settings, add “json” under search, formats.'
  if (status === 401 || status === 403) return `${s.name} does not accept this key. Check that you copied all of it.`
  if (status === 402 || status === 432 || status === 433) return `${s.name} knows this key, but the account has no questions left. Look in your account there.`
  if (status === 429) return `${s.name} was asked too often just now. Wait a minute and try again.`
  return status === 0 ? `${s.name} could not be reached. Check your internet connection.` : `${s.name} has a problem right now (${status || 'no answer'}). Try it again later.`
}
/** After this long without an answer the next search of the whole web is asked as well, in ms. */
const SLOW = 2_000
/** A list this long is good enough to ask nobody else. */
const ENOUGH = 3
/** So long the answer of a search of the whole web is remembered, in ms. Only in the memory, because their terms forbid to keep it. */
const TRANSIENT = 10 * 60_000
/** Several lists become one. A page several services name goes up, and no site takes more than two places. */
export function merge(lists: { source: Source; hits: Hit[] }[], question: string, perSite = PER_SITE, now = Date.now()): Found[] {
  const all = new Map<string, Found>()
  for (const { source, hits } of lists) hits.forEach((h, i) => {
    const key = same(h.address), old = all.get(key), points = source.weight / (i + 4)
    if (!old) { all.set(key, { ...h, passages: [...h.passages], score: points, from: [source.name] }); return }
    old.score += points
    if (!old.from.includes(source.name)) old.from.push(source.name)
    old.passages.push(...h.passages.filter((p) => !old.passages.includes(p)))
    old.picture ??= h.picture
    old.recipe ??= h.recipe
    old.date ??= h.date
    old.item ??= h.item
  })
  const said = question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [], own = said.filter((w) => !isCommon(w)), words = new Set(own.length ? own : said)
  for (const f of all.values()) {
    const text = `${f.title} ${f.passages.join(' ')}`.toLowerCase(), met = [...words].filter((w) => text.includes(w)).length
    f.score *= 0.6 + (0.4 * met) / Math.max(1, words.size)
    if (weak(f.address, f.title) && !names(question, siteOf(f.address))) f.score *= 0.4
    if (wantsNew(question)) f.score *= byDate(f.date, now)
  }
  const sites = new Map<string, number>()
  return [...all.values()].sort((a, b) => b.score - a.score).filter((f) => { const s = siteOf(f.address), n = (sites.get(s) ?? 0) + 1; sites.set(s, n); return n <= perSite || names(question, s) })
}

const bare = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** In a collection people mostly ask for a thing by its name: the one that is called so goes first, then those with all the words in their title. */
export function byName(all: Found[], question: string): Found[] {
  const q = bare(question), words = q.split(' ').filter((w) => w.length > 2 && !isCommon(w))
  const much = (f: Found): number => { const t = bare(f.title), there = new Set(t.split(' ')); return t === q ? 4 : words.length && words.every((w) => there.has(w)) ? 1.6 : 1 }
  return all.map((f) => ({ ...f, score: f.score * much(f) })).sort((a, b) => b.score - a.score)
}

/** Search on the web, pages, pictures, places and maps. One for the whole app. */
export class Web {
  readonly net: Net
  readonly pictures: WebPictures
  #o: WebOptions
  #keep: Keep
  #gates = new Map<string, Gate>()
  #saved: Record<string, Saved>
  #safe: Promise<Safe>
  constructor(o: WebOptions) {
    this.#o = o
    this.#keep = new Keep(o.folder, o.most)
    this.net = new Net(o.net)
    this.pictures = new WebPictures(this.net, this.#keep)
    const minutes = new Map<string, number[]>()
    for (const s of SOURCES) {
      const group = s.rules.group ?? s.id, minute = minutes.get(group) ?? []
      minutes.set(group, minute)
      this.#gates.set(s.id, new Gate(s.id, s.rules, this.#keep, o.fetch ?? straight, () => o.onChange?.(this.status()), minute))
    }
    o.db.exec('CREATE TABLE IF NOT EXISTS kept (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
    const row = o.db.prepare('SELECT value FROM kept WHERE key = \'web\'').get() as { value: string } | undefined
    try { this.#saved = row ? (JSON.parse(row.value) as Record<string, Saved>) : {} } catch { this.#saved = {} }
    this.#safe = openSafe(o.folder)
  }
  close(): void { this.#signing?.stop.abort(); this.net.close(); this.#keep.close() }
  /** The pages that came out of a public search. Only these are ever looked up at a search engine, never an address the user wrote or one that only the user's own server knows. */
  #listed = new Set<string>()

  /** What the searches of the whole web said in the last minutes. */
  #lately = new Map<string, { at: number; found: Search }>()

  /** Turned on: by itself for open sources, only by the user for the others. */
  #on(s: Source): boolean { const own = this.#saved[s.id]; return (s.asks || s.local) && !own?.key && !own?.signed ? own?.on === true : own?.on !== false }
  #state(s: Source): 'ready' | 'resting' | 'needs' | 'off' | 'unread' {
    const own = this.#saved[s.id]
    if (s.unread) return 'unread'
    if (own?.on === false || (s.asks && !this.#on(s))) return 'off'
    if (s.needs && !own?.[s.needs] && !own?.signed && !(s.bare && own?.bare) && !(s.local && own?.on)) return 'needs'
    return this.#gates.get(s.id)!.resting ? 'resting' : 'ready'
  }
  status(): WebStatus {
    return {
      services: SOURCES.map((s) => {
        const own = this.#saved[s.id], state = this.#state(s), g = this.#gates.get(s.id)!
        return { id: s.id, name: s.name, what: s.what, on: !s.unread && this.#on(s), state, ...(s.whole ? { whole: true as const } : {}), ...(state === 'resting' ? { until: new Date(g.until).toISOString(), why: g.why } : {}), ...(s.needs ? { needs: s.needs } : {}), ...(s.takes ? { takes: s.takes } : {}), ...(s.local ? { local: true as const } : {}), ...(s.needs === 'key' || s.takes ? { hasKey: !!own?.key } : {}), ...(s.signIn ? { signIn: s.signIn.how } : {}), ...(own?.signed ? { signed: true as const } : {}), ...(s.bare ? { bare: s.bare } : {}), ...(own?.bare ? { bareOn: true as const } : {}), ...(this.#signing?.service === s.id && this.#signing.asked ? { signing: this.#signing.asked } : {}), ...(this.#trouble.has(s.id) ? { trouble: this.#trouble.get(s.id)! } : {}), ...(own?.address ? { address: own.address } : {}) }
      }),
      kept: this.#keep.size(),
    }
  }
  async set({ service, on, key, address }: { service: string; on?: boolean; key?: string; address?: string }): Promise<WebStatus> {
    const s = this.#known(service), own = { ...this.#saved[service] }
    if (s.unread) throw new Error(`Nobody has read the terms of ${s.name} yet, so it can't be turned on.`)
    if (on !== undefined) own.on = on
    if (key !== undefined) { if (s.needs !== 'key' && !s.takes) throw new Error('This service needs no key.'); const hidden = key.trim() ? (await this.#safe).hide(key.trim()) : null; this.#leave(s, own); if (hidden) own.key = hidden; else delete own.key }
    if (address !== undefined) {
      if (address.trim()) own.address = addressOf(address); else delete own.address
      // A key goes only to the address it was entered for.
      if (own.key && key === undefined) delete own.key
    }
    return this.#store(service, own)
  }
  #store(service: string, own: Saved): WebStatus {
    this.#saved = { ...this.#saved, [service]: own }
    this.#o.db.prepare('INSERT INTO kept VALUES (\'web\', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(JSON.stringify(this.#saved))
    this.#gates.get(service)!.wake()
    const now = this.status()
    this.#o.onChange?.(now)
    return now
  }
  /** Out of the account there, whatever comes next. */
  #leave(s: Source, own: Saved): void {
    if (this.#signing?.service === s.id) this.#signing.stop.abort()
    const old = own.signed
    delete own.signed; delete own.bare
    this.#trouble.delete(s.id)
    if (old && s.signIn) void this.#safe.then((safe) => giveBack(s.signIn!, JSON.parse(safe.show(old)) as Signed, this.#o.fetch ?? straight)).catch(() => {})
  }

  /** One at a time: whoever begins with another one has left the first. */
  #signing: Signing | null = null
  #trouble = new Map<string, string>()
  async signIn(service: string): Promise<WebStatus> {
    const s = this.#known(service)
    if (!s.signIn) throw new Error('This service has no such way in. It needs a key.')
    this.#signing?.stop.abort()
    this.#trouble.delete(service)
    const mine: Signing = this.#signing = { service, stop: new AbortController() }, { signal } = mine.stop
    await new Promise<void>((shown, failed) => {
      const over = (): void => { if (this.#signing === mine) this.#signing = null }
      signIn(s.signIn!, { fetch: this.#o.fetch ?? straight, name: s.name, signal, second: this.#o.second, show: (a) => { mine.asked = a; this.#o.onChange?.(this.status()); shown() } }).then(async (got) => {
        const safe = await this.#safe
        signal.throwIfAborted()
        over()
        const { address: _, key: __, bare: ___, signed: ____, ...own } = this.#saved[service] ?? {}
        this.#store(service, { ...own, on: true, signed: safe.hide(JSON.stringify(got)) })
      }).catch((e: unknown) => {
        over()
        const why = signal.aborted ? '' : e instanceof Error && !('code' in e) ? e.message : `${s.name} could not be reached. Check your internet connection.`
        if (why) this.#trouble.set(service, why)
        this.#o.onChange?.(this.status())
        failed(new Error(why || 'Signing in was stopped.'))
      })
    })
    return this.status()
  }
  stopSigning(): WebStatus { this.#signing?.stop.abort(); this.#signing = null; const now = this.status(); this.#o.onChange?.(now); return now }

  /** The key from signing in, renewed when its time is nearly over. Most services take the old one back only once, so all who ask at the same moment share one renewal, and it ends even when the question was stopped. */
  #renewing = new Map<string, Promise<Signed>>()
  async #fresh(s: Source): Promise<Signed> {
    const hidden = this.#saved[s.id]!.signed!, now = JSON.parse((await this.#safe).show(hidden)) as Signed
    if (!now.until || now.until - 60_000 > Date.now()) return now
    const other = this.#renewing.get(s.id)
    if (other) return other
    // It was renewed while this one waited for the safe.
    if (this.#saved[s.id]?.signed !== hidden) return this.#saved[s.id]?.signed ? this.#fresh(s) : Promise.reject(new Refused('This service is no longer connected.'))
    const run = renew(s.signIn!, now, this.#o.fetch ?? straight, AbortSignal.timeout(20_000)).then(async (next) => {
      const safe = await this.#safe
      // The user went out meanwhile.
      if (this.#saved[s.id]?.signed !== hidden) { void giveBack(s.signIn!, next, this.#o.fetch ?? straight); throw new Refused('This service is no longer connected.') }
      this.#store(s.id, { ...this.#saved[s.id], signed: safe.hide(JSON.stringify(next)) })
      return next
    }).catch((e: unknown) => {
      if (e instanceof Refused) throw e
      if (e instanceof Ended && this.#saved[s.id]?.signed === hidden) {
        // It doesn't go on without the account by itself: the user never chose that.
        const { signed: _, on: __, ...own } = this.#saved[s.id]!
        this.#trouble.set(s.id, 'Your sign-in has ended. Sign in again.')
        this.#store(s.id, own)
      } else this.#gates.get(s.id)!.rest('it gave no new key')
      throw new Refused(`${s.name} can't be asked right now.`)
    }).finally(() => { this.#renewing.delete(s.id) })
    this.#renewing.set(s.id, run)
    return run
  }
  #known(service: string): Source { const s = SOURCES.find((x) => x.id === service); if (!s) throw new Error('This service is not known.'); return s }
  /** One test question. Only what works is saved, so nobody finds out in the middle of a research that a key was wrong. */
  async try({ service, key, address, bare }: { service: string; key?: string; address?: string; bare?: true }): Promise<WebTry> {
    const s = this.#known(service), own = this.#saved[service]
    if (!s.search || !s.whole) throw new Error('This service needs no test.')
    if (bare && !s.bare) throw new Error('This service needs an account.')
    if (!bare && !key?.trim() && own?.signed) return this.#trySigned(s)
    const alone = !!s.bare && (!!bare || (!!own?.bare && !key?.trim())), given = bare ? undefined : key?.trim() || (own?.key && address === undefined ? (await this.#safe).show(own.key) : undefined), where = address?.trim() ? addressOf(address) : own?.address
    if (s.needs === 'key' && !given && !s.local && !alone) return { works: false, found: 0, problem: 'Paste the key first.', status: this.status() }
    if (s.needs === 'address' && !where) return { works: false, found: 0, problem: 'Write the address of the server first.', status: this.status() }
    // A gate of its own, so a wrong key doesn't send the service to rest.
    let status = 0, said = ''
    const local = !!s.local && !given, ask = this.#o.fetch ?? straight, gate = new Gate(s.id, { gap: 0, atOnce: 1, ms: 12_000 }, this.#keep, async (url, o) => { const r = await ask(url, o); status = r.status; said = r.text; return r }, () => {})
    try {
      const found = (await s.search({ text: 'history of the bicycle', what: 'anything', language: 'en', most: 8 }, { gate, address: local ? s.local! : where ?? s.address, ...(given ? { key: given } : {}) })).length
      if (!found) return { works: false, found, problem: `${s.name} answered, but found nothing for a test question. ${s.needs === 'address' ? 'Look in its settings whether any search is turned on.' : 'Try it again in a moment.'}`, status: this.status() }
      if (bare) { const next = { ...own }; this.#leave(s, next); delete next.key; return { works: true, found, status: this.#store(service, { ...next, on: true, bare: true }) } }
      return { works: true, found, status: await this.set({ service, on: true, ...(key?.trim() ? { key } : {}), ...(address?.trim() ? { address } : {}) }) }
    } catch { return { works: false, found: 0, problem: alone && (status === 401 || status === 403) ? `${s.name} wants an account from you right now.` : wrong(s, status, local), ...(local && status === 401 ? signInAt(said) : {}), status: this.status() } }
  }
  async #trySigned(s: Source): Promise<WebTry> {
    try {
      const { gate, ...a } = await this.#asking(s, AbortSignal.timeout(30_000)), found = (await s.search!({ text: 'history of the bicycle', what: 'anything', language: 'en', most: 8 }, { ...a, gate })).length
      if (found) gate.good()
      return found ? { works: true, found, status: this.status() } : { works: false, found, problem: `${s.name} answered, but found nothing for a test question. Try it again in a moment.`, status: this.status() }
    } catch { return { works: false, found: 0, problem: this.#trouble.get(s.id) ?? `${s.name} said no just now. Try it again later, or sign in again.`, status: this.status() } }
  }
  empty(): WebStatus { this.#lately.clear(); this.#seen.clear(); this.#keep.empty(); const now = this.status(); this.#o.onChange?.(now); return now }

  async #asking(s: Source, signal: AbortSignal | undefined, language = 'en', trail?: Trail): Promise<Asking> {
    const own = this.#saved[s.id], got = own?.signed && s.signIn ? await this.#fresh(s) : null
    return { gate: this.#gates.get(s.id)!, address: got ? s.signIn!.asks ?? s.address : (s.local && !own?.key ? s.local : own?.address ?? s.address).replace('{language}', language), signal, ...(got ? { key: got.access, signed: true as const } : own?.key && (s.needs === 'key' || s.takes) ? { key: (await this.#safe).show(own.key) } : {}), feed: (address) => this.#feed(address, trail, signal), spot: async (name) => { try { return (await this.places(name, 1, trail ?? { asked: new Set(), opened: new Set() }, signal))[0] } catch { signal?.throwIfAborted(); return undefined } } }
  }
  /** The headlines of one publisher. A few minutes old is new enough, and nobody is asked twice for the same. */
  async #feed(address: string, trail: Trail | undefined, signal?: AbortSignal): Promise<Item[]> {
    const key = Keep.key('feed', address), kept = this.#keep.json<Item[]>('answer', key, trail?.since)
    if (kept) return kept
    let items: Item[] = []
    try {
      const got = await this.net.get(address, { signal, ms: 3_000, accept: 'application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9' })
      if (got.status === 200) { items = readFeed(decode(got.data, got.charset)); trail?.opened.add(siteOf(address)) }
    } catch { signal?.throwIfAborted() }
    // An empty one is kept as well, so a publisher who says no is left alone for a while.
    this.#keep.putJson('answer', key, items, FRESH.news)
    return items
  }
  #source(id: string): Source | null { const s = SOURCES.find((x) => x.id === id)!; return this.#state(s) === 'ready' ? s : null }

  /** How long until the whole web can be searched again, in ms. 0 for now, null when the user connected no service for it. */
  whole(): number | null { const all = SOURCES.filter((s) => s.whole && ['ready', 'resting'].includes(this.#state(s))).map((s) => this.#gates.get(s.id)!.wait); return all.length ? Math.min(...all) : null }
  /** Whether a search of the whole web is ready that takes many questions in a row. */
  get brisk(): boolean { return SOURCES.some((s) => s.whole && s.rules.gap <= 250 && this.#state(s) === 'ready') }
  /** Asks one search of the whole web after the other, until one brings enough: first those with the user's own account or server, then the others. So a question goes to as few of them as possible, and none is used up for nothing. */
  async #inTurn(all: Source[], ask: (s: Source) => Promise<number>, signal: AbortSignal): Promise<void> {
    const mine = (s: Source): number => { const own = this.#saved[s.id]; return own?.key || own?.signed || (s.needs && !own?.bare) ? 0 : 1 }, running: Promise<void>[] = []
    let served = false
    for (const s of all.toSorted((a, b) => mine(a) - mine(b))) {
      if (served || signal.aborted) break
      const one = ask(s).then((n) => { if (n >= ENOUGH) served = true }, () => {})
      running.push(one)
      await soon(one, SLOW)
    }
    await Promise.all(running)
  }

  /** A short rest is waited out once, because an answer a few seconds later is better than none. */
  async #breath(signal?: AbortSignal): Promise<boolean> {
    const waits = SOURCES.filter((s) => s.search && ['ready', 'resting'].includes(this.#state(s))).map((s) => this.#gates.get(s.id)!.wait).filter((n) => n > 0), ms = Math.min(...waits)
    if (!waits.length || ms > (this.#o.breath ?? 12_000)) return false
    await new Promise<void>((ok) => { const t = setTimeout(done, ms + 50); function done(): void { clearTimeout(t); signal?.removeEventListener('abort', done); ok() } signal?.addEventListener('abort', done, { once: true }) })
    signal?.throwIfAborted()
    return true
  }
  /** Asks the collections at the same time, and next to them one search of the whole web after the other. The first good list goes out through `early`, and slow ones are not waited for longer than it is worth. */
  async search(text: string, what: What, most: number, trail: Trail, o: { signal?: AbortSignal; early?: (hits: Found[]) => void; patience?: number; /** An answer without the search of the whole web doesn't count as kept. */ whole?: boolean } = {}, again = true): Promise<Search> {
    const question = text.replace(/\s+/g, ' ').trim().slice(0, 1_000), connected = this.whole() !== null, key = Keep.key('search', question.toLowerCase(), what, String(most), connected ? 'whole' : 'open')
    const last = this.#lately.get(key), kept = last && Date.now() - last.at < TRANSIENT && last.at >= (trail.since ?? 0) ? last.found : this.#keep.json<Search>('answer', key, trail.since)
    if (kept && !(o.whole && kept.note)) return kept
    const fits = SOURCES.filter((s) => s.search && this.#state(s) === 'ready' && (s.fits?.({ text: question, what }) ?? !s.kinds)), wides = fits.filter((s) => s.whole), ready = [...fits.filter((s) => !s.whole).toSorted((a, b) => b.weight - a.weight).slice(0, wides.length ? AT_ONCE - 1 : AT_ONCE), ...wides]
    if (!ready.length && again && await this.#breath(o.signal)) return this.search(text, what, most, trail, o, false)
    if (!ready.length) throw new Refused('No search service can be asked right now. They are turned off, or they are resting because they were asked too often. Tell the user, and say that they can add another service in the settings.')
    const lists: { source: Source; hits: Hit[] }[] = [], language = languageOf(question), stop = new AbortController(), signal = o.signal ? AbortSignal.any([o.signal, stop.signal]) : stop.signal
    let enough = (): void => {}, some = (): void => {}
    const plenty = new Promise<void>((r) => { enough = r }), any = new Promise<void>((r) => { some = r })
    const ask = async (source: Source): Promise<number> => {
      const a = await this.#asking(source, signal, language, trail)
      trail.asked.add(source.name)
      const hits = (await source.search!({ text: what === 'recipes' && !/re[cz]e[pt]/i.test(question) ? `${question} recipe` : question, what, language, most: Math.max(8, most) }, a)).filter((h) => { try { webAddress(h.address); return true } catch { return false } })
      a.gate.good()
      if (!hits.length || stop.signal.aborted) return 0
      lists.push({ source, hits })
      o.early?.(merge(lists, question).slice(0, most))
      some()
      if (source.whole && hits.length >= ENOUGH) enough()
      return hits.length
    }
    const wide = ready.filter((s) => s.whole), settled = Promise.allSettled([...ready.filter((s) => !s.whole).map(ask), this.#inTurn(wide, ask, signal)])
    try {
      await soon(Promise.race([settled, plenty.then(() => soon(settled, 350)), any.then(() => soon(settled, wide.length ? 4_000 : 2_000))]), o.patience ?? 6_000)
    } finally { stop.abort() }
    o.signal?.throwIfAborted()
    if (!lists.length && again && SOURCES.some((s) => s.search && this.#state(s) === 'resting') && await this.#breath(o.signal)) return this.search(text, what, most, trail, o, false)
    const hits = merge(lists, question).slice(0, most), asked = lists.some((l) => l.source.whole), late = connected && !asked
    const found: Search = { hits, ...(connected ? {} : { open: true as const }), ...(late && hits.length ? { note: `The search of the whole web didn't answer, so this comes only from ${lists.map((l) => l.source.name).join(' and ')}.` } : {}) }
    if (this.#listed.size > 3_000) this.#listed.clear()
    const own = new Set(SOURCES.filter((s) => s.needs === 'address').map((s) => s.name))
    for (const h of hits) if (h.from.some((name) => !own.has(name))) this.#listed.add(same(h.address))
    // Half an answer should not be the answer for the whole day.
    if (hits.length && asked) {
      const now = Date.now()
      for (const [k, x] of this.#lately) if (now - x.at >= TRANSIENT || this.#lately.size > 200) this.#lately.delete(k)
      this.#lately.set(key, { at: now, found })
    } else if (hits.length) this.#keep.putJson('answer', key, found, what === 'news' || late ? FRESH.news : FRESH.answer)
    return found
  }

  /** Asks the collections behind one place of the tool `search`. null: none of them can be asked right now. */
  async look(where: Where, text: string, most: number, trail: Trail, signal?: AbortSignal): Promise<Found[] | null> {
    const question = text.replace(/\s+/g, ' ').trim().slice(0, 1_000), key = Keep.key('look', where, question.toLowerCase(), String(most)), kept = this.#keep.json<Found[]>('answer', key, trail.since)
    if (kept) return kept
    const all = SOURCES.filter((s) => s.search && s.kinds?.includes(where) && this.#state(s) === 'ready').slice(0, AT_ONCE)
    if (!all.length) return null
    const lists: { source: Source; hits: Hit[] }[] = [], language = languageOf(question), stop = new AbortController(), both = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal
    let failed = 0
    const work = Promise.all(all.map(async (source) => {
      try {
        const a = await this.#asking(source, both, language, trail)
        trail.asked.add(source.name)
        const hits = (await source.search!({ text: question, what: 'anything', language, most, place: where }, a)).filter((h) => { try { webAddress(h.address); return true } catch { return false } })
        a.gate.good()
        if (hits.length && !stop.signal.aborted) lists.push({ source, hits })
      } catch { failed++ }
    }))
    try { await soon(work, 12_000) } finally { stop.abort() }
    signal?.throwIfAborted()
    if (!lists.length) return failed === all.length ? null : []
    // The order of a single collection means something, such as the newest first.
    const [one] = lists, hits = lists.length > 1 ? byName(merge(lists, question, most * lists.length), question).slice(0, most) : one!.hits.slice(0, most).map((h) => ({ ...h, score: 1, from: [one!.source.name] }))
    this.#keep.putJson('answer', key, hits, Math.min(FRESH.answer, ...lists.map((l) => l.source.fresh ?? FRESH.answer), ...(failed ? [FRESH.news] : [])))
    return hits
  }

  /** Videos of YouTube, found by a connected search of the whole web. Each one is looked up there first: what is gone or may not be shown elsewhere is left out. */
  async videos(text: string, most: number, trail: Trail, signal: AbortSignal): Promise<Video[]> {
    const question = text.replace(/\s+/g, ' ').trim().slice(0, 300), youtube = this.#source('youtube'), wide = SOURCES.filter((s) => s.whole && this.#state(s) === 'ready'), key = question.toLowerCase(), last = this.#seen.get(key)
    if (!youtube || !wide.length) return []
    // Only in the memory: what a search of the whole web found may not be kept.
    if (last && Date.now() - last.at < TRANSIENT && last.at >= (trail.since ?? 0)) return last.found
    const ids = new Set<string>(), language = languageOf(question)
    await this.#inTurn(wide, async (s) => {
      const a = await this.#asking(s, signal, language, trail), before = ids.size
      trail.asked.add(s.name)
      for (const h of await s.search!({ text: `${question} site:youtube.com`, what: 'anything', language, most: 12, place: 'videos' }, a)) { const id = videoIn(h.address); if (id) ids.add(id) }
      a.gate.good()
      return ids.size - before
    }, signal)
    signal.throwIfAborted()
    if (!ids.size) return []
    const a = await this.#asking(youtube, signal)
    trail.asked.add(youtube.name)
    const found = (await Promise.all([...ids].slice(0, most + 4).map(async (id): Promise<Video | null> => {
      try {
        const j: unknown = JSON.parse(await a.gate.ask(`${a.address}?${new URLSearchParams({ url: `https://www.youtube.com/watch?v=${id}`, format: 'json' })}`, { signal, about: true })), title = words((j as { title?: unknown }).title, 200), channel = words((j as { author_name?: unknown }).author_name, 100)
        return title ? { id, title, ...(channel ? { channel } : {}) } : null
      } catch { signal.throwIfAborted(); return null }
    }))).filter((v): v is Video => !!v).slice(0, most)
    if (this.#seen.size > 100) this.#seen.clear()
    if (found.length) this.#seen.set(key, { at: Date.now(), found })
    return found
  }
  #seen = new Map<string, { at: number; found: Video[] }>()

  /** The weather at a place. null when no place has this name. */
  async weather(name: string, trail: Trail, signal?: AbortSignal): Promise<Omit<WebWeather, 'n'> | null> {
    const [spot] = await this.places(name, 1, trail, signal), s = this.#source('metno')
    if (!spot) return null
    if (!s) throw new Refused('The weather service can\'t be asked right now.')
    // Two digits are about a kilometre. That is enough for the weather, and it says less.
    const lat = spot.lat.toFixed(2), lon = spot.lon.toFixed(2), key = Keep.key('weather', lat, lon)
    trail.asked.add(s.name)
    let raw = this.#keep.json<string>('answer', key, trail.since)
    if (!raw) {
      const a = await this.#asking(s, signal)
      raw = await a.gate.ask(`${a.address}?${new URLSearchParams({ lat, lon })}`, { signal })
      if (forecast(raw, spot, 0)) { a.gate.good(); this.#keep.putJson('answer', key, raw, 2 * FRESH.news) }
    }
    return forecast(raw, spot, clock(spot.lon))
  }
  /** What an amount is worth in other currencies. null when the question names none. */
  async money(text: string, trail: Trail, signal?: AbortSignal): Promise<Omit<WebMoney, 'n'> | null> {
    const m = moneyIn(text), s = this.#source('frankfurter')
    if (!m) return null
    if (!s) throw new Refused('The service for exchange rates can\'t be asked right now.')
    const key = Keep.key('money', m.from, ...m.to), kept = this.#keep.json<{ code: string; rate: number; date: string }[]>('answer', key, trail.since)
    trail.asked.add(s.name)
    let rates = kept
    if (!rates) {
      const a = await this.#asking(s, signal)
      let j: unknown
      try { j = JSON.parse(await a.gate.ask(`${a.address}/v2/rates?${new URLSearchParams({ base: m.from, quotes: m.to.join(',') })}`, { signal, about: true })) } catch (e) { signal?.throwIfAborted(); throw e instanceof SyntaxError ? new Refused('The service for exchange rates gave an answer that can\'t be read.') : e }
      rates = list(j).flatMap((r) => { const code = words(r['quote'], 5), rate = r['rate'], date = words(r['date'], 10); return code && m.to.includes(code) && typeof rate === 'number' && rate > 0 && date ? [{ code, rate, date }] : [] })
      if (rates.length) { a.gate.good(); this.#keep.putJson('answer', key, rates, 4 * FRESH.news) }
    }
    if (!rates.length) throw new Refused(`There is no exchange rate for ${[m.from, ...m.to].join(', ')}.`)
    return { amount: m.amount, from: m.from, to: rates.map((r) => ({ code: r.code, name: moneyName(r.code), rate: r.rate, amount: Number((m.amount * r.rate).toPrecision(8)) })), date: rates[0]!.date }
  }

  /** One page, from what is kept or from the web. */
  async read(address: string, trail: Trail, o: { signal?: AbortSignal; ms?: number; fresh?: number } = {}): Promise<Page> {
    const at = webAddress(address).href, key = Keep.key('page', at)
    const kept = this.#keep.json<Page>('page', key, trail.since)
    if (kept) return kept
    trail.opened.add(siteOf(at))
    const got = await this.net.get(at, { signal: o.signal, ms: o.ms })
    trail.opened.add(siteOf(got.address))
    if (got.status !== 200) throw new Refused(got.status === 404 || got.status === 410 ? 'This page does not exist any more.' : `This site does not let the app read this page (${got.status}).`)
    let page: Page
    if (got.type === 'application/pdf' || got.data.subarray(0, 5).toString('latin1') === '%PDF-') {
      if (!this.#o.pdf) throw new Refused('This is a PDF file, and it can\'t be read here.')
      if (got.cut) throw new Refused('This PDF file is too large to read.')
      page = { address: got.address, title: decodeURIComponentSafe(new URL(got.address).pathname.split('/').at(-1) || siteOf(got.address)), site: siteOf(got.address), blocks: await this.#o.pdf(got.data, o.signal), links: [], facts: { recipes: [], places: [], products: [], questions: [] }, bare: false }
    } else if (/^(?:text\/plain|application\/json|text\/markdown)$/.test(got.type)) {
      page = { address: got.address, title: siteOf(got.address), site: siteOf(got.address), blocks: decode(got.data, got.charset).slice(0, 400_000).split(/\n\s*\n/).filter((b) => b.trim()), links: [], facts: { recipes: [], places: [], products: [], questions: [] }, bare: false }
    } else if (!got.type || /html|xml/.test(got.type)) {
      page = readPage(decode(got.data, got.charset), got.address)
      if (page.bare && !page.paid) page = await this.#copy(at, trail, o.signal) ?? page
    } else throw new Refused('This is not a page that can be read.')
    this.#keep.putJson('page', key, page, o.fresh ?? (page.date && Date.now() - Date.parse(page.date) < 3 * 86_400_000 ? 4 * FRESH.news : FRESH.page))
    return page
  }

  /** A page that shows nothing without a full browser. Only when the user turned that service on, and never for a site that says no or a page that has to be paid. */
  async #copy(address: string, trail: Trail, signal?: AbortSignal): Promise<Page | null> {
    const s = this.#source('keenable')
    if (!s || !this.#listed.has(same(address))) return null
    trail.asked.add(s.name)
    try { const a = await this.#asking(s, signal), page = await copyOf(a, address); a.gate.good(); return page } catch { signal?.throwIfAborted(); return null }
  }

  async shots(text: string, most: number, trail: Trail, signal?: AbortSignal): Promise<Shot[]> {
    const key = Keep.key('shots', text.toLowerCase().trim(), String(most)), kept = this.#keep.json<Shot[]>('answer', key)
    if (kept) return kept
    const language = languageOf(text), out: Shot[] = []
    // One after the other: the second is asked only when the first brought too little.
    for (const id of ['commons', 'openverse']) {
      const s = this.#source(id)
      if (!s || out.length >= Math.min(3, most)) continue
      trail.asked.add(s.name)
      try { const a = await this.#asking(s, signal, language); out.push(...await s.pictures!({ text, what: 'pictures', language, most }, a)); a.gate.good() } catch { signal?.throwIfAborted() }
    }
    const shots = [...new Map(out.map((x) => [x.address, x])).values()].slice(0, most)
    if (shots.length) this.#keep.putJson('answer', key, shots, FRESH.answer)
    return shots
  }

  async places(text: string, most: number, trail: Trail, signal?: AbortSignal): Promise<Spot[]> {
    const key = Keep.key('places', text.toLowerCase().trim(), String(most)), kept = this.#keep.json<Spot[]>('answer', key)
    if (kept) return kept
    const s = this.#source('photon')
    if (!s) throw new Refused('The service that finds places can\'t be asked right now.')
    trail.asked.add(s.name)
    const a = await this.#asking(s, signal), l = languageOf(text)
    const found = spots(await a.gate.ask(`${a.address}?${new URLSearchParams({ q: text.slice(0, 300), limit: String(most), lang: ['de', 'fr'].includes(l) ? l : 'en' })}`, { signal }))
    a.gate.good()
    if (found.length) this.#keep.putJson('answer', key, found, FRESH.place)
    return found
  }
  /** Opening hours and the like. Without them the place is still worth showing, so nothing fails here. */
  async details(spot: Spot, trail: Trail, signal?: AbortSignal): Promise<Details> {
    const key = Keep.key('details', spot.osm), kept = this.#keep.json<Details>('answer', key), s = this.#source('nominatim')
    if (kept || !s) return kept ?? {}
    trail.asked.add(s.name)
    try {
      const a = await this.#asking(s, signal), [kind, id] = spot.osm.split('/') as [string, string]
      const d = details(await a.gate.ask(`${a.address}/lookup?${new URLSearchParams({ osm_ids: `${kind[0]!.toUpperCase()}${id}`, format: 'jsonv2', extratags: '1' })}`, { signal }))
      a.gate.good()
      this.#keep.putJson('answer', key, d, FRESH.place)
      return d
    } catch { signal?.throwIfAborted(); return {} }
  }
  async wiki(title: string, language: string, trail: Trail, signal?: AbortSignal): Promise<WikiPage | null> {
    const key = Keep.key('wiki', language, title), kept = this.#keep.json<WikiPage>('answer', key), s = this.#source('wikipedia')
    if (kept || !s || !/^[a-z-]{2,12}$/.test(language)) return kept
    trail.asked.add(s.name)
    try { const a = await this.#asking(s, signal, language), p = await wikiPage(a, title); a.gate.good(); if (p) this.#keep.putJson('answer', key, p, FRESH.place); return p } catch { signal?.throwIfAborted(); return null }
  }

  async photosOf(title: string, language: string, most: number, trail: Trail, signal?: AbortSignal): Promise<Shot[]> {
    const key = Keep.key('photos', language, title, String(most)), kept = this.#keep.json<Shot[]>('answer', key), s = this.#source('wikipedia')
    if (kept || !s || !/^[a-z-]{2,12}$/.test(language)) return kept ?? []
    trail.asked.add(s.name)
    try { const a = await this.#asking(s, signal, language), p = await wikiPhotos(a, title, most); a.gate.good(); if (p.length) this.#keep.putJson('answer', key, p, FRESH.place); return p } catch { signal?.throwIfAborted(); return [] }
  }

  /** One square of the map. It stays here for at least a week, as the map service asks. */
  async tile(t: { z: number; x: number; y: number; load?: boolean }): Promise<{ type: string; data: Buffer } | null> {
    const key = `${t.z}/${t.x}/${t.y}`, kept = this.#keep.get('tile', key), s = this.#source('tiles')
    if (kept || !t.load || !s) return kept
    const work = this.#tiles.get(key) ?? this.#tile(s, key, t).finally(() => { this.#tiles.delete(key) })
    this.#tiles.set(key, work)
    return work
  }
  #tiles = new Map<string, Promise<{ type: string; data: Buffer } | null>>()
  async #tile(s: Source, key: string, t: { z: number; x: number; y: number }): Promise<{ type: string; data: Buffer } | null> {
    const g = this.#gates.get(s.id)!
    try {
      const got = await this.net.get((this.#saved[s.id]?.address ?? s.address).replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y)), { most: 512 * 1_024, whole: true, accept: 'image/png' })
      if (got.status === 429 || got.status === 403 || got.status === 503) g.rest(`it said ${got.status}`)
      if (got.status !== 200 || got.data.subarray(1, 4).toString('latin1') !== 'PNG') return null
      this.#keep.put('tile', key, 'image/png', got.data, FRESH.tile)
      return { type: 'image/png', data: got.data }
    } catch { return null }
  }
}
function decodeURIComponentSafe(s: string): string { try { return decodeURIComponent(s) } catch { return s } }
export { best }
