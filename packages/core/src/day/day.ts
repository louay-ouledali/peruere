import { randomUUID } from 'node:crypto'
import { DAY_LIMITS, type Day, type DayEvent, type DayNews, type DaySource, type DayWork } from '@app/shared'
import { readFeed, type Item } from '../web/feeds.ts'
import { decode, Refused, webAddress, type Ask, type Got } from '../web/net.ts'
import { weatherWords } from '../web/sky.ts'
import { message } from '../util/text.ts'
import { calendarName, eventsBetween, isCalendar } from './calendar.ts'

interface Source { id: string; kind: 'calendar' | 'feed'; name: string; address: string }
export interface KeptDay { sources: Source[]; place: string | null }
export interface DayOptions {
  read: () => KeptDay | null
  write: (k: KeptDay) => void
  onChange: (d: Day) => void
  get: (address: string, ask: Ask) => Promise<Got>
  weather: (place: string, signal: AbortSignal) => Promise<Day['weather'] | null>
  /** What the app itself did and will do between two moments. */
  work: (since: Date, until: Date) => { waits: DayWork[]; done: DayWork[]; comes: DayWork[] }
  /** Calendars of connected services. What their events bring carries the name of their calendar in `from`. */
  others?: { calendars: () => { id: string; name: string; read?: string; problem?: string }[]; dates: (days: number, fresh: boolean) => Promise<DayEvent[]> }
  now?: () => Date
}
interface Read { at: number; text?: string; /** What stands in it for the days that begin here, so a large calendar is gone through once a day. */ events?: { from: number; all: DayEvent[] }; items?: Item[]; problem?: string; tried: number }
const OLD = 30 * 60_000, MOST = 12 * 2 ** 20, NEWS = 20, DAYS = 7
const dateOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

interface Sky { place: string; at: number; tried: number; is?: Day['weather']; problem?: string }
/** The page of the day. It reads only what the user added, only while somebody looks, and no model has a part in it. */
export class DayPage {
  #o: DayOptions
  #k: KeptDay
  /** Only in memory: what stands in a private calendar isn't written anywhere else. */
  #read = new Map<string, Read>()
  #weather: Sky | null = null
  /** From the connected calendars: what they brought, which were asked, and when. */
  #more: { all: DayEvent[]; of: string; tried: number } = { all: [], of: '', tried: 0 }
  #busy: Promise<void> | null = null
  #again = false
  #end = new AbortController()
  constructor(o: DayOptions) { this.#o = o; this.#k = o.read() ?? { sources: [], place: null } }
  close(): void { this.#end.abort() }

  get(fresh = false): Day { this.#load(fresh); return this.#view() }
  async add(address: string, name?: string): Promise<Day> {
    if (this.#k.sources.length >= DAY_LIMITS.sources) throw new Error(`${DAY_LIMITS.sources} are the most. Remove one first.`)
    const at = webAddress(address.trim().replace(/^webcals?:/i, 'https:')).href
    if (this.#k.sources.some((s) => s.address === at)) throw new Error('This one is there already.')
    const { text, items } = await this.#fetch(at)
    // The same address could have been added while this one was read.
    if (this.#k.sources.some((s) => s.address === at)) throw new Error('This one is there already.')
    const own = text ? calendarName(text) : '', s: Source = { id: randomUUID(), kind: text ? 'calendar' : 'feed', name: name?.trim() || own || new URL(at).hostname.replace(/^www\./, ''), address: at }, now = this.#now().getTime()
    this.#read.set(s.id, { at: now, tried: now, ...(text ? { text } : { items: items! }) })
    this.#keep({ ...this.#k, sources: [...this.#k.sources, s] })
    return this.#told()
  }
  remove(id: string): Day { this.#read.delete(id); this.#keep({ ...this.#k, sources: this.#k.sources.filter((s) => s.id !== id) }); return this.#told() }
  place(place: string | null): Day { this.#weather = null; this.#keep({ ...this.#k, place: place?.trim() || null }); this.#load(false); return this.#told() }

  /** There is something to look at. */
  get used(): boolean { return this.#k.sources.length > 0 || !!this.#k.place || this.#calendars().length > 0 }
  #calendars(): { id: string; name: string; read?: string; problem?: string }[] { return this.#o.others?.calendars() ?? [] }
  /** When the appointment that runs now is over, as far as the calendars were read. One of more than four hours is no meeting. */
  running(): number | null {
    const now = this.#now().getTime()
    const ends = this.#view().events.flatMap((e) => { const from = Date.parse(e.at), to = Date.parse(e.until ?? ''); return !e.allDay && from <= now && to > now && to - from <= 4 * 3_600_000 ? [to] : [] })
    return ends.length ? Math.max(...ends) : null
  }
  /** The coming entries, read anew when old. For a schedule that waits for one. */
  async coming(ms = 10_000): Promise<DayEvent[]> {
    this.#load(false)
    let clock: ReturnType<typeof setTimeout> | undefined
    if (this.#busy) await Promise.race([this.#busy, new Promise<void>((r) => { clock = setTimeout(r, ms) })])
    clearTimeout(clock)
    return this.#view().events
  }
  /** What stands in the calendars the user added between two moments, past ones too. `failed`: the names of those that were never read. */
  async between(from: number, to: number): Promise<{ events: DayEvent[]; failed: string[] }> {
    await this.coming()
    const all = this.#k.sources.filter((s) => s.kind === 'calendar').map((s) => ({ s, text: this.#read.get(s.id)?.text }))
    return { events: all.flatMap(({ s, text }) => (text ? eventsBetween(text, from, to, s.name) : [])), failed: all.filter((x) => !x.text).map((x) => x.s.name) }
  }
  /** The same in words for the AI, read anew when it is old. What takes long comes the next time. */
  async told(ms = 10_000): Promise<string> {
    this.#load(false)
    let clock: ReturnType<typeof setTimeout> | undefined
    if (this.#busy) await Promise.race([this.#busy, new Promise<void>((r) => { clock = setTimeout(r, ms) })])
    clearTimeout(clock)
    // Nothing there and nothing read yet are two things. Whoever mixes them up says a date is in no calendar when it is.
    const d = this.#view(), since = (iso: string): string => new Date(iso).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' }), blind = d.sources.filter((s) => s.kind === 'calendar' && !s.read)
    const wrong = [...d.sources.flatMap((s) => (s.problem ? [`${s.name} could not be read: ${s.problem} ${s.read ? `What stands here of it is from ${since(s.read)}.` : 'What stands in it is missing here, so don’t say that a date isn’t there.'}`] : !s.read ? [`${s.name} is still being read. What stands in it is missing here, so don’t say that ${s.kind === 'calendar' ? 'a date isn’t' : 'there is nothing new'} there. Look again in a moment.`] : [])), ...(d.weatherProblem ? [`No weather: ${d.weatherProblem}`] : [])], list = (name: string, all: DayWork[]): string => (all.length ? `${name}\n${all.map((w) => `- ${w.title}`).join('\n')}` : '')
    return [this.words() || (blind.length ? 'No dates are known yet.' : 'No dates in the next seven days, and nothing else on the page.'), list('Waits for the user in this app', d.waits), list('Done by itself since last night', d.done), list('Still planned in this app today', d.comes), ...wrong].filter(Boolean).join('\n\n')
  }

  words(): string {
    const d = this.#view(), when = (iso: string): string => new Date(iso).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }), whole = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
    const part = (name: string, lines: string[]): string => (lines.length ? `${name}\n${lines.join('\n')}` : '')
    return [
      part('My dates for the next days', d.events.slice(0, 60).map((e) => `- ${e.allDay ? `${whole(e.at)}, all day` : when(e.at)}: ${e.title}${e.where ? `, ${e.where}` : ''}`)),
      d.weather ? `The weather\n${weatherWords(d.weather, this.#now())}` : '',
      part('Headlines', d.news.slice(0, 15).map((n) => `- ${n.title} (${n.from})`)),
    ].filter(Boolean).join('\n\n')
  }

  #now(): Date { return this.#o.now?.() ?? new Date() }
  #keep(k: KeptDay): void { this.#k = k; this.#o.write(k) }
  #told(): Day { const d = this.#view(); this.#o.onChange(d); return d }
  #view(): Day {
    const now = this.#now(), from = new Date(now), to = new Date(now), night = new Date(now)
    from.setHours(0, 0, 0, 0); to.setHours(0, 0, 0, 0); to.setDate(to.getDate() + DAYS); night.setHours(0, 0, 0, 0); night.setHours(-6)
    const tomorrow = new Date(from); tomorrow.setDate(tomorrow.getDate() + 1)
    const events: DayEvent[] = [], lists: DayNews[][] = [], sources: DaySource[] = []
    for (const s of this.#k.sources) {
      const r = this.#read.get(s.id)
      sources.push({ id: s.id, kind: s.kind, name: s.name, site: new URL(s.address).hostname.replace(/^www\./, ''), ...(r?.at ? { read: new Date(r.at).toISOString() } : {}), ...(r?.problem ? { problem: r.problem } : {}) })
      if (r?.text) { if (r.events?.from !== from.getTime()) r.events = { from: from.getTime(), all: eventsBetween(r.text, from.getTime(), to.getTime(), s.name) }; events.push(...r.events.all) }
      if (r?.items) lists.push([...r.items].sort((a, b) => b.at - a.at).slice(0, NEWS).map((i) => ({ title: i.title, address: i.address, from: s.name, ...(i.at ? { at: new Date(i.at).toISOString() } : {}) })))
    }
    const others = this.#calendars(), names = new Set(others.map((c) => c.name))
    for (const c of others) sources.push({ id: c.id, kind: 'calendar', name: c.name, site: '', service: true, ...(c.read ? { read: c.read } : {}), ...(c.problem ? { problem: c.problem } : {}) })
    // The same appointment often stands in two calendars: it counts once, and the one the user added wins.
    const mark = (e: DayEvent): string => `${Math.floor(Date.parse(e.at) / 60_000)} ${e.title.trim().toLowerCase()}`, had = new Set(events.map(mark))
    for (const e of this.#more.all) {
      const begins = Date.parse(e.at)
      if (!names.has(e.from) || had.has(mark(e)) || begins >= to.getTime() || !(e.until ? Date.parse(e.until) > from.getTime() : begins >= from.getTime())) continue
      had.add(mark(e)); events.push(e)
    }
    // One of each in turn, so a loud feed doesn't push the others away.
    const news: DayNews[] = [], seen = new Set<string>()
    for (let n = 0; n < NEWS; n++) for (const l of lists) { const i = l[n]; if (i && news.length < NEWS && !seen.has(i.address)) { seen.add(i.address); news.push(i) } }
    const { place } = this.#k, w = this.#weather?.place === place ? this.#weather : null
    return { date: dateOf(now), sources, events: events.sort((a, b) => a.at.localeCompare(b.at)), news, ...(place ? { place } : {}), ...(w?.is ? { weather: w.is } : {}), ...(w?.problem ? { weatherProblem: w.problem } : {}), ...this.#o.work(night, tomorrow), loading: !!this.#busy }
  }
  #load(fresh: boolean): void {
    // What was asked for while it read is read right after.
    if (this.#busy) { if (fresh || this.#due(false).length || this.#sky(false) || this.#ask(false)) this.#again = true; return }
    const due = this.#due(fresh), sky = this.#sky(fresh), more = this.#ask(fresh)
    if (!due.length && !sky && !more) return
    this.#busy = Promise.all([...due.map((s) => this.#one(s)), ...(sky ? [this.#look(sky)] : []), ...(more ? [this.#others(more, fresh)] : [])]).then(() => {}, () => {}).then(() => {
      this.#busy = null
      if (this.#end.signal.aborted) return
      if (this.#again) { this.#again = false; this.#load(false) }
      this.#told()
    })
  }
  #due(fresh: boolean): Source[] { const now = this.#now().getTime(); return this.#k.sources.filter((s) => fresh || now - (this.#read.get(s.id)?.tried ?? 0) > OLD) }
  #sky(fresh: boolean): string | null { const { place } = this.#k; return place && (fresh || this.#weather?.place !== place || this.#now().getTime() - this.#weather.tried > OLD) ? place : null }
  /** The connected calendars that have to be asked now, as one word. null: none. */
  #ask(fresh: boolean): string | null {
    const of = this.#calendars().map((c) => c.id).join()
    if (!of) { this.#more = { all: [], of: '', tried: 0 }; return null }
    return fresh || of !== this.#more.of || this.#now().getTime() - this.#more.tried > OLD ? of : null
  }
  async #others(of: string, fresh: boolean): Promise<void> {
    this.#more = { all: this.#more.all, of, tried: this.#now().getTime() }
    try { this.#more.all = await this.#o.others!.dates(DAYS, fresh) } catch { /* what was there stays */ }
  }
  async #one(s: Source): Promise<void> {
    const old = this.#read.get(s.id), now = this.#now().getTime()
    let next: Read
    try { next = { at: now, tried: now, ...await this.#fetch(s.address) } } catch (e) { next = { ...old, at: old?.at ?? 0, tried: now, problem: message(e) } }
    if (this.#k.sources.some((x) => x.id === s.id)) this.#read.set(s.id, next)
  }
  async #look(place: string): Promise<void> {
    const old = this.#weather?.place === place ? this.#weather : null, now = this.#now().getTime()
    let next: Sky
    try { const is = await this.#o.weather(place, this.#end.signal); next = { place, at: now, tried: now, ...(is ? { is } : { problem: `No place called ${place} was found.` }) } } catch (e) { next = { ...old, place, at: old?.at ?? 0, tried: now, problem: message(e) } }
    if (this.#k.place === place) this.#weather = next
  }
  async #fetch(address: string): Promise<{ text?: string; items?: Item[] }> {
    const got = await this.#o.get(address, { signal: this.#end.signal, most: MOST, whole: true, ms: 20_000, accept: 'text/calendar,application/rss+xml,application/atom+xml,application/xml;q=0.9,*/*;q=0.5' })
    if (got.status === 401 || got.status === 403 || got.status === 404) throw new Refused('This address doesn’t let the app in. In your calendar, look for its private address in the form iCal.')
    if (got.status !== 200) throw new Refused(`The site answered with the fault ${got.status}.`)
    const text = decode(got.data, got.charset)
    if (isCalendar(text)) return { text }
    const items = readFeed(text)
    if (!items.length) throw new Refused('There is no calendar and no feed at this address.')
    return { items }
  }
}
