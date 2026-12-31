import { RESEARCH_SOURCES, type AnswerStats, type Research, type ResearchQuestion, type ResearchSize, type WebFound, type WebSource } from '@app/shared'
import { add } from '../connector/prices.ts'
import { sentWith } from '../connector/wire.ts'
import { Halted, type Answer, type Turn } from '../engine/engine.ts'
import { message } from '../util/text.ts'
import { wait } from '../util/wait.ts'
import { pagePieces } from '../web/desk.ts'
import { siteOf } from '../web/page.ts'
import { best, terms, wanted } from '../web/passages.ts'
import { soon } from '../web/pictures.ts'
import { languageOf } from '../web/services.ts'
import type { Trail, Web } from '../web/web.ts'
import * as forms from './forms.ts'
import type { Form } from './forms.ts'
import { headingsFor, type Headings } from './headings.ts'
import { keyOf, type Ledger, type Note, type Source } from './ledger.ts'
import { alike, citesIn, fits, harmless, joined, known, Lookup, marked, numbersIn, tokensOf, touches, uncited, units, type Unit } from './text.ts'

export const SIZES: Record<ResearchSize, { questions: number; rounds: number; searches: number; sections: number; words: number; /** How long it waits in all for a search that rests, in ms. */ patience: number }> = {
  quick: { questions: 4, rounds: 1, searches: 12, sections: 4, words: 130, patience: 3 * 60_000 },
  normal: { questions: 7, rounds: 2, searches: 30, sections: 7, words: 220, patience: 40 * 60_000 },
  deep: { questions: 10, rounds: 3, searches: 70, sections: 10, words: 350, patience: 8 * 60 * 60_000 },
}
interface Search { text: string; /** How often it was tried without the whole web answering. */ tries: number }
interface Candidate { address: string; title: string; site: string; piece?: string; date?: string; picture?: string; /** What the search service says stands on the page. */ excerpts: string[] }
/** What is known about looking into one question. */
/** So many pages that the model left out are kept for each search. */
const SPARE = 3
interface Look { searches: Search[]; tried: string[]; found: Candidate[]; /** Pages the model left out though they are about the subject, the best first. */ rest?: Candidate[]; round: number; /** Pages that brought something. */ good: number; compared?: boolean }
interface Section { title: string; questions: string[]; text?: string; checked?: boolean }
/** Everything a run needs to go on, saved after each step. */
export interface Kept {
  /** Nothing that was found before this moment counts. For runs that come again and again. */
  since?: number
  research: Research
  alone: boolean
  /** The task with the answers of the user. */
  brief: string
  looks: Record<string, Look>
  title?: string
  sections: Section[]
  searches: number
  waited: number
  missed: string[]
  dropped: number
  early: boolean
  /** A search went only to open sources, because no search of the whole web is connected. */
  narrow?: true
  asked: string[]
  opened: string[]
  stats: AnswerStats
  /** Measured in this run, in ms, for the time that is left. */
  took: { pages: [n: number, ms: number]; sections: [n: number, ms: number] }
}
export const begun = (task: string, size: ResearchSize, alone: boolean): Kept => ({
  research: { task, size, state: 'working', phase: 'task', questions: [], pagesRead: 0, sourcesUsed: 0, wishes: [], secondsLeft: null }, alone, brief: task, looks: {}, sections: [], searches: 0, waited: 0, missed: [], dropped: 0, early: false, asked: [], opened: [],
  stats: { readTokens: 0, cachedTokens: 0, writtenTokens: 0, readPerSecond: 0, writePerSecond: 0, seconds: 0 }, took: { pages: [0, 0], sections: [0, 0] },
})
export interface Who { modelId: string; contextTokens: number }
export interface RunOptions {
  web: Web
  ledger: Ledger
  kept: Kept
  messageId: string
  sessionId: string
  signal: AbortSignal
  /** Plans and writes. */
  main: Who
  /** Only makes the plan, from nothing but the words of the user. Missing: `main` does. */
  planner?: Who
  /** The reader also does the small jobs in between, such as search words and comparing, so that `main` only makes the outline and writes. */
  sparing?: boolean
  /** Reads. The same as `main` when there is no small one. */
  reader: Who
  /** The reader runs elsewhere, so it can read several pages at once and larger pieces. */
  wide: boolean
  /** `hard`: may think as the session is set. */
  ask: (who: Who, turns: Turn[], o: { room: number; hard: boolean; signal: AbortSignal }) => Promise<Answer>
  onChange: (r: Research) => void
  /** Numbers that sources already have in this session. */
  numbers: Map<string, number>
  /** Seconds, as guessed before anything was measured. */
  guess: () => number | null
  day: () => string
  /** The shortest time between two searches, in ms. */
  space: number
  /** Stretches or shortens the waits, for tests. */
  patience?: number
  /** Longest answer of a model, in ms. */
  slow?: number
}
/** So many tokens of a page at once: enough for its best parts, and little enough for a slow computer. */
const PAGE = { near: 3_000, far: 8_000 }
const HOLD = 30_000

/** One research, led by the app. Every step asks a model one small thing in a fresh window, and what came out is saved before the next one. */
export class Run {
  #o: RunOptions
  #k: Kept
  #r: Research
  /** Ends the reading only. */
  #enough = new AbortController()
  #answer: (() => void) | null = null
  #lastSearch = 0
  #reading = new Set<string>()
  constructor(o: RunOptions) { this.#o = o; this.#k = o.kept; this.#r = o.kept.research; if (this.#k.early) this.#enough.abort(); this.#trail = { asked: new Set(o.kept.asked), opened: new Set(o.kept.opened), ...(o.kept.since ? { since: o.kept.since } : {}) } }
  #trail: Trail
  get kept(): Kept { return this.#k }

  async go(): Promise<{ text: string; web: WebFound; stats: AnswerStats }> {
    const from = Date.now(), before = this.#k.stats.seconds, r = this.#r
    r.state = 'working'
    const clock = setInterval(() => { this.#k.stats.seconds = before + (Date.now() - from) / 1_000 }, 1_000); clock.unref()
    try {
      if (r.phase === 'task') await this.#task()
      if (r.phase === 'plan') await this.#plan()
      if (r.phase === 'read') await this.#read()
      if (r.phase === 'outline') await this.#outline()
      if (r.phase === 'write') await this.#write()
      return await this.#check()
    } finally { clearInterval(clock); this.#k.stats.seconds = before + (Date.now() - from) / 1_000; this.#k.asked = [...this.#trail.asked]; this.#k.opened = [...this.#trail.opened] }
  }

  // What the user does in the middle.
  answers(all: string[]): void {
    if (this.#r.state !== 'needs-you' || this.#r.phase !== 'task') throw new Error('This research has no open questions to you.')
    const said = (this.#r.asks ?? []).flatMap((q, i) => (all[i]?.trim() ? [`${q} ${all[i]!.trim()}`] : []))
    if (said.length) this.#k.brief = `${this.#r.task}\n\nThey were asked, and answered:\n${said.join('\n')}`
    delete this.#r.asks
    this.#release()
  }
  planned(questions: string[]): void {
    if (this.#r.state !== 'needs-you' || this.#r.phase !== 'plan') throw new Error('This research does not wait for a plan.')
    this.#questions(questions)
    this.#release()
  }
  say(text: string): void { this.#r.wishes = [...this.#r.wishes, text]; this.#save() }
  /** Reads nothing more. */
  finish(): void {
    if (['task', 'plan'].includes(this.#r.phase) || !this.#o.ledger.notes(this.#o.messageId).length) throw new Error('Nothing useful was read yet, so there is nothing to write about. You can stop it instead.')
    if (this.#r.phase !== 'read') return
    this.#k.early = true
    this.#enough.abort()
    this.#save()
  }
  #release(): void { const go = this.#answer; this.#answer = null; this.#r.state = 'working'; this.#save(); go?.() }
  /** Waits for the user, however long it takes. */
  #user(): Promise<void> {
    this.#r.state = 'needs-you'
    delete this.#r.doing
    this.#save()
    const { signal } = this.#o
    return new Promise((ok, no) => {
      const stop = (): void => { this.#answer = null; no(signal.reason as Error) }
      if (signal.aborted) return stop()
      signal.addEventListener('abort', stop, { once: true })
      this.#answer = () => { signal.removeEventListener('abort', stop); ok() }
    })
  }

  #save(): void {
    if (this.#o.signal.aborted) return
    this.#k.asked = [...this.#trail.asked]; this.#k.opened = [...this.#trail.opened]
    this.#r.secondsLeft = this.#left()
    this.#o.ledger.save(this.#o.messageId, this.#o.sessionId, this.#k)
    this.#o.onChange(structuredClone(this.#r))
  }
  #doing(text: string): void { if (this.#r.doing === text) return; this.#r.doing = text; this.#save() }
  #phase(p: Research['phase']): void { this.#r.phase = p; delete this.#r.doing; this.#save() }
  #left(): number | null {
    const r = this.#r, guess = this.#o.guess(), { pages: [pn, pms], sections: [sn, sms] } = this.#k.took, limit = RESEARCH_SOURCES[r.size]
    if (r.phase === 'task' || r.phase === 'plan') return guess
    const page = pn ? pms / pn / 1_000 : guess === null ? null : (guess * 0.7) / limit
    const count = this.#k.sections.length || Math.min(SIZES[r.size].sections, Math.max(1, r.questions.length)), section = sn ? sms / sn / 1_000 : guess === null ? (page === null ? null : page * 3) : (guess * 0.3) / count
    if (page === null || section === null) return null
    // Writing and checking are about the same work.
    const done = this.#k.sections.reduce((n, s) => n + (s.checked ? 2 : s.text !== undefined ? 1 : 0), 0)
    return Math.round((r.phase === 'read' && !this.#k.early ? Math.max(0, limit - r.pagesRead) * page : 0) + (count * 2 - done) * section)
  }

  /** The task as every step gets it, with what the user added in the meantime. */
  get #brief(): string { return `${this.#k.brief.slice(0, 6_000)}${this.#r.wishes.length ? `\n\nThey added later, and this counts most:\n${this.#r.wishes.slice(-10).map((w) => `- ${w.slice(0, 600)}`).join('\n')}` : ''}` }
  #room(who: Who, form: Form<unknown>): number { return Math.max(700, Math.min(12_000, who.contextTokens - form.room - tokensOf(form.text) - 900)) }

  /** One question to a model. An answer that breaks its form gets one more try. null when that didn't help: then the app goes on without it. */
  async #fill<T>(form: Form<T>, o: { reader?: boolean; planner?: boolean; writer?: boolean; hard?: boolean; signal?: AbortSignal; more?: Turn[] } = {}): Promise<T | null> {
    const turns: Turn[] = [{ role: 'system', content: forms.SYSTEM(this.#o.day()) }, { role: 'user', content: form.text }, ...(o.more ?? [])]
    const first = await this.#say(turns, form.room, o), read = form.read(first)
    if (read !== null) return read
    return form.read(await this.#say([...turns, { role: 'assistant', content: first.slice(0, 600) || '(empty)' }, { role: 'user', content: form.again }], form.room, { ...o, hard: false }))
  }
  /** A text of the report. When most of it is in another language than the task, it is written once more. */
  async #told(form: Form<string>): Promise<string> {
    const first = await this.#fill(form, { hard: true, writer: true }) ?? ''
    if (!this.#foreign(first)) return first
    const said = await this.#say([{ role: 'system', content: forms.SYSTEM(this.#o.day()) }, { role: 'user', content: form.text }, { role: 'assistant', content: first }, { role: 'user', content: forms.tongue(this.#brief) }], form.room, { writer: true })
    if (forms.keeps(said)) return first
    const again = form.read(said)
    return again && !this.#foreign(again) ? again : first
  }
  #foreign(text: string): boolean { const own = languageOf(this.#r.task), all = units(text).filter((u) => uncited(u.text).length > 25), other = all.filter((u) => languageOf(uncited(u.text)) !== own); return all.length > 0 && other.length > all.length * 0.6 }
  async #say(turns: Turn[], room: number, o: { reader?: boolean; planner?: boolean; writer?: boolean; hard?: boolean; signal?: AbortSignal }): Promise<string> {
    const who = o.planner && this.#o.planner ? this.#o.planner : o.reader || (this.#o.sparing && !o.planner && !o.writer) ? this.#o.reader : this.#o.main, stop = o.signal ? AbortSignal.any([this.#o.signal, o.signal]) : this.#o.signal
    let hard = !!o.hard
    for (let i = 0; ; i++) {
      const limit = AbortSignal.timeout(this.#o.slow ?? 30 * 60_000)
      try {
        const a = await this.#o.ask(who, turns, { room, hard, signal: AbortSignal.any([stop, limit]) })
        this.#tally(a.stats)
        // It thought until its room was used up. Without thinking there is an answer.
        if (hard && !a.text.trim()) { hard = false; continue }
        return a.text.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').trim()
      } catch (e) {
        const went = sentWith(e); if (went.length) this.#k.stats.sentTo = [...new Set([...(this.#k.stats.sentTo ?? []), ...went])]
        stop.throwIfAborted()
        if (e instanceof Halted || i >= 2) throw e
        console.error('research:', message(e))
        await wait(2_000 * (this.#o.patience ?? 1), stop)
      }
    }
  }
  #tally(s: AnswerStats): void {
    const t = this.#k.stats, cost = add(t.cost, s.cost)
    t.readTokens += s.readTokens; t.cachedTokens = s.cachedTokens; t.writtenTokens += s.writtenTokens; t.readPerSecond = s.readPerSecond; t.writePerSecond = s.writePerSecond
    if (s.by) t.by = [...new Set([...(t.by ?? []), ...s.by])]
    if (s.sentTo) t.sentTo = [...new Set([...(t.sentTo ?? []), ...s.sentTo])]
    if (cost !== undefined) t.cost = cost
  }

  async #task(): Promise<void> {
    if (!this.#k.alone) {
      if (!this.#r.asks) { this.#doing('Reads the task'); this.#r.asks = await this.#fill(forms.ask(this.#brief), { hard: true, planner: true }) ?? [] }
      if (this.#r.asks.length) await this.#user()
      delete this.#r.asks
    }
    this.#phase('plan')
  }
  async #plan(): Promise<void> {
    const most = SIZES[this.#r.size].questions
    if (!this.#r.questions.length) {
      this.#doing('Makes a plan')
      this.#questions(await this.#fill(forms.plan(this.#brief, most), { hard: true, planner: true }) ?? [this.#r.task.replace(/\s+/g, ' ').slice(0, 400)])
    }
    if (!this.#k.alone) await this.#user()
    this.#phase('read')
  }
  #questions(all: string[]): void {
    this.#r.questions = all.map((text, i): ResearchQuestion => ({ id: `q${i + 1}`, text, state: 'waiting', pages: 0, notes: 0 }))
    this.#k.looks = Object.fromEntries(this.#r.questions.map((q) => [q.id, { searches: [], tried: [], found: [], round: 0, good: 0 } satisfies Look]))
  }

  /** Pages for one question in this round. A quarter is kept for what turns out to be missing. */
  #share(l: Look): number { const { size, questions } = this.#r; return Math.max(2, Math.floor((RESEARCH_SOURCES[size] * 0.75) / questions.length)) + l.round * 2 }
  async #read(): Promise<void> {
    const limit = RESEARCH_SOURCES[this.#r.size], signal = AbortSignal.any([this.#o.signal, this.#enough.signal])
    try {
      for (;;) {
        signal.throwIfAborted()
        if (this.#r.pagesRead >= limit) break
        const pages = this.#next(this.#o.wide ? 3 : 1, limit - this.#r.pagesRead)
        if (pages.length) { await Promise.all(pages.map(([q, c]) => this.#page(q, c, signal))); continue }
        if (!await this.#more(signal)) break
      }
    } catch (e) { if (!this.#enough.signal.aborted || this.#o.signal.aborted) throw e }
    this.#o.signal.throwIfAborted()
    if (!this.#k.early) for (const q of this.#r.questions) await this.#compare(q, this.#k.looks[q.id]!, this.#o.signal)
    for (const q of this.#r.questions) if (q.state !== 'thin') q.state = q.notes >= 2 ? 'done' : 'thin'
    for (const l of Object.values(this.#k.looks)) for (const s of l.searches) if (s.tries) this.#k.missed.push(s.text)
    if (!this.#o.ledger.notes(this.#o.messageId).length) throw new Error('Nothing useful could be read on the web. The search services may be resting, or this computer is offline. You can go on with it later.')
    this.#phase('outline')
  }
  #open(q: ResearchQuestion): boolean { return q.state === 'waiting' || q.state === 'working' }
  /** The next pages to read, one question after the other. */
  #next(how: number, left: number): [ResearchQuestion, Candidate][] {
    const out: [ResearchQuestion, Candidate][] = []
    for (const q of this.#r.questions) {
      const l = this.#k.looks[q.id]!
      if (!this.#open(q) || l.good >= this.#share(l)) continue
      for (const c of l.found) { if (out.length >= Math.min(how, left) || l.good + out.filter(([x]) => x === q).length >= this.#share(l)) break; if (!out.some(([, x]) => keyOf(x.address) === keyOf(c.address))) out.push([q, c]) }
    }
    return out
  }

  /** Nothing is left to read right now: searches for the next question, or finds out what is missing. False when all is done. */
  async #more(signal: AbortSignal): Promise<boolean> {
    const open = this.#r.questions.filter((q) => this.#open(q)), spare = SIZES[this.#r.size].searches - this.#k.searches
    let wait = false
    for (const q of open) {
      const l = this.#k.looks[q.id]!
      q.state = 'working'
      if (l.good < this.#share(l) && !l.searches.length && !l.tried.length) {
        this.#doing(`Looks into: ${q.text}`)
        const most = this.#r.size === 'quick' ? 1 : 2, found = await this.#fill(forms.words(this.#brief, q.text, most), { signal }) ?? [q.text.slice(0, 200)]
        l.searches = found.map((text) => ({ text, tries: 0 }))
        this.#save()
      }
      if (l.good < this.#share(l) && l.searches.length && spare > 0) {
        // Searches that only small collections answered are asked again when the whole web can be.
        const whole = this.#o.web.whole(), s = l.searches.find((x) => !x.tries) ?? (whole === 0 ? l.searches.find((x) => x.tries < 4) : undefined)
        if (s && (whole === 0 || !s.tries)) { await this.#search(q, l, s, signal); return true }
        if (whole !== null && l.searches.some((x) => x.tries < 4)) { wait = true; continue }
      }
      await this.#settle(q, l, spare, signal)
      return true
    }
    return wait ? this.#hold(signal) : false
  }
  /** The search rests, and so does the research. */
  async #hold(signal: AbortSignal): Promise<boolean> {
    const left = SIZES[this.#r.size].patience * (this.#o.patience ?? 1) - this.#k.waited, ms = this.#o.web.whole()
    if (ms === null || ms > left) {
      // It would take too long. What is there has to do, and the report says so.
      for (const q of this.#r.questions) { const l = this.#k.looks[q.id]!; if (this.#open(q)) { this.#k.missed.push(...l.searches.map((s) => s.text)); l.tried.push(...l.searches.map((s) => s.text)); l.searches = []; l.round = 99 } }
      this.#save()
      return true
    }
    const until = new Date(Date.now() + ms)
    this.#doing(ms > 60_000 ? `The search has to rest. It goes on at ${String(until.getHours()).padStart(2, '0')}:${String(until.getMinutes()).padStart(2, '0')}` : 'The search has to rest for a moment')
    // In pieces, because a user may add a key in the meantime, and a laptop that slept wakes up late.
    const piece = Math.min(ms + 50, HOLD), from = Date.now()
    await wait(piece, signal)
    this.#k.waited += Math.min(Date.now() - from, piece * 2)
    return true
  }
  async #search(q: ResearchQuestion, l: Look, s: Search, signal: AbortSignal): Promise<void> {
    const gap = this.#lastSearch + (this.#o.web.brisk ? Math.min(500, this.#o.space) : this.#o.space) - Date.now()
    if (gap > 0) await wait(gap, signal)
    this.#doing(`Searches: ${s.text}`)
    this.#lastSearch = Date.now()
    let whole = false
    try {
      const { hits, note, open } = await this.#o.web.search(s.text, 'anything', 8, this.#trail, { signal, whole: true, patience: 9_000 })
      whole = !note && !open && hits.length > 0
      if (open) this.#k.narrow = true
      this.#k.searches++
      const read = this.#o.ledger.pages(this.#o.messageId), sites = new Map<string, number>()
      for (const p of read.values()) sites.set(p.site, (sites.get(p.site) ?? 0) + 1)
      const most = Math.max(2, Math.ceil(RESEARCH_SOURCES[this.#r.size] / 5))
      // A page is read once. When it helps with two questions, the better question gets it.
      const fresh = hits.flatMap((h): Candidate[] => { const site = siteOf(h.address), key = keyOf(h.address); return read.has(key) || l.found.some((c) => keyOf(c.address) === key) || (sites.get(site) ?? 0) >= most ? [] : [{ address: h.address, title: h.title, site, excerpts: h.passages.slice(0, 6), ...(h.passages[0] ? { piece: h.passages[0].slice(0, 300) } : {}), ...(h.date ? { date: h.date } : {}), ...(h.picture ? { picture: h.picture } : {}) }] })
      const order = fresh.length > 2 ? await this.#fill(forms.choose(q.text, fresh), { reader: true, signal }) : null
      // "None fits" about the whole web, while nothing is known yet: the two best are read all the same. Such a search is rare, and what a page really says is checked anyway.
      const none = order?.length === 0 && whole && !l.good && !l.found.length
      const chosen = none ? fresh.slice(0, 2) : order ? order.map((n) => fresh[n - 1]!) : fresh
      l.found.push(...chosen)
      l.rest = [...(l.rest ?? []), ...fresh.filter((c) => !chosen.includes(c) && !this.#astray(`${c.title}\n${c.excerpts.join('\n')}`)).slice(0, SPARE)]
    } catch (e) { signal.throwIfAborted(); if (e instanceof Halted) throw e; console.error('research, search:', message(e)) }
    if (whole || this.#o.web.whole() === null) { l.searches = l.searches.filter((x) => x !== s); l.tried.push(s.text) } else s.tries++
    this.#save()
  }

  async #page(q: ResearchQuestion, c: Candidate, signal: AbortSignal): Promise<void> {
    const { web, ledger, messageId, wide } = this.#o, from = Date.now(), l = this.#k.looks[q.id]!, key = keyOf(c.address)
    const gone = (): void => { l.found = l.found.filter((x) => x !== c) }
    if (this.#reading.has(key)) return gone()
    this.#reading.add(key)
    try {
      q.state = 'working'
      this.#doing(`Reads ${c.site}`)
      // The next page is fetched while the model is busy with this one.
      const ahead = wide ? undefined : l.found[l.found.indexOf(c) + 1]
      let pieces: string[] = [], source: Source = { key, address: c.address, title: c.title, site: c.site, ...(c.date ? { date: c.date } : {}), ...(c.picture ? { picture: c.picture } : {}) }
      try {
        const p = await web.read(c.address, this.#trail, { signal, ms: 15_000 })
        if (!p.bare) { pieces = pagePieces(p); source = { ...source, title: p.title || c.title, ...(p.date ? { date: p.date } : {}), ...(p.by ? { by: p.by } : {}), ...(p.picture ? { picture: p.picture } : {}) } }
      } catch { signal.throwIfAborted() }
      // Sites that let nobody in are still known from what the search service gave out of them.
      if (pieces.join('').length < 200) { if (c.excerpts.join('').length < 200) { gone(); this.#save(); return } pieces = c.excerpts; source.by = undefined; source.excerpt = true }
      if (ahead) void web.read(ahead.address, this.#trail, { signal, ms: 15_000 }).catch(() => {})
      const text = pieces.join('\n'), found = this.#astray(`${source.title}\n${text}`) ? [] : await this.#notes(q, source, pieces, new Lookup(text), signal)
      signal.throwIfAborted()
      const before = ledger.notes(messageId, q.id).length
      ledger.together(() => {
        ledger.addPage(messageId, source, text)
        for (const n of found) ledger.addNote(messageId, { question: q.id, page: key, ...n })
        gone()
        const now = ledger.notes(messageId, q.id).length
        q.pages++; q.notes = now; this.#r.pagesRead++
        if (now > before) { l.good++; this.#r.sourcesUsed++ }
        const t = this.#k.took.pages; t[0]++; t[1] += (Date.now() - from) / (wide ? 2 : 1)
        ledger.save(messageId, this.#o.sessionId, this.#k)
      })
      this.#save()
    } finally { this.#reading.delete(key) }
  }
  /** What it is all about: the words that the task and most of the questions share, such as "green" and "roof". */
  #subject(): string[] { const all = this.#r.questions.map((q) => new Set(terms(q.text))); return wanted(this.#r.task).filter((t) => t.length > 2 && all.filter((x) => x.has(t)).length >= Math.max(2, all.length * 0.6)) }
  /** A page in the language of the task that has none of these words is about something else. A small model takes facts out of it all the same. */
  #astray(text: string): boolean { const subject = this.#subject(); if (subject.length < 2 || languageOf(text.slice(0, 5_000)) !== languageOf(this.#r.task)) return false; const there = new Set(terms(text)); return !subject.some((t) => there.has(t)) }
  /** What a page says about a question. A note counts only when its quote really stands in the page. */
  async #notes(q: ResearchQuestion, s: Source, pieces: string[], page: Lookup, signal: AbortSignal): Promise<{ claim: string; quote: string }[]> {
    const empty = forms.notes(this.#brief, q.text, s, ''), { reader, wide } = this.#o
    // Counted, not guessed: a page in Japanese has far fewer letters in the same room.
    const tokens = Math.min(this.#room(reader, empty), wide ? PAGE.far : PAGE.near)
    let letters = tokens * 3.3, text = best(pieces, q.text, letters).join('\n…\n')
    while (tokensOf(text) > tokens) { letters *= 0.7; text = best(pieces, q.text, letters).join('\n…\n') }
    const form = forms.notes(this.#brief, q.text, s, text)
    const real = (all: forms.Said[]): { claim: string; quote: string }[] => all.flatMap((n) => {
      const quote = page.find(n.quote)
      if (!quote) return []
      // A figure that the quote doesn't have was made up or mixed up. Then the page speaks for itself.
      const held = numbersIn(`${quote} ${s.date ?? ''}`), claim = harmless(uncited(marked(n.claim))).trim().slice(0, 500)
      return [{ quote, claim: claim && numbersIn(claim).every((f) => known(f, held)) ? claim : quote.slice(0, 400) }]
    })
    const said = await this.#fill(form, { reader: true, signal })
    if (!said?.length) return []
    const good = real(said)
    if (good.length) return good
    const second = await this.#say([{ role: 'system', content: forms.SYSTEM(this.#o.day()) }, { role: 'user', content: form.text }, { role: 'assistant', content: said.map((n) => `CLAIM: ${n.claim}\nQUOTE: ${n.quote}`).join('\n') }, { role: 'user', content: forms.copyAgain }], form.room, { reader: true, signal })
    return real(form.read(second) ?? [])
  }
  /** A question has its pages, or there are none left. Is it answered? */
  async #settle(q: ResearchQuestion, l: Look, spare: number, signal: AbortSignal): Promise<void> {
    // A small model likes to pick one page and to find that enough. One page is no research, so the next best ones are read as well.
    if (l.good < this.#share(l) && this.#r.pagesRead < RESEARCH_SOURCES[this.#r.size]) {
      const read = this.#o.ledger.pages(this.#o.messageId), next = l.rest?.find((c) => !read.has(keyOf(c.address)))
      l.rest = next ? l.rest!.slice(l.rest!.indexOf(next) + 1) : []
      if (next) { l.found.push(next); this.#save(); return }
    }
    const { ledger, messageId } = this.#o, notes = ledger.notes(messageId, q.id).filter((n) => !n.double), claims = fits(notes.map((n) => n.claim), 2_000)
    if (l.round < SIZES[this.#r.size].rounds && spare > 0 && this.#r.pagesRead < RESEARCH_SOURCES[this.#r.size]) {
      this.#doing(`Checks what is missing: ${q.text}`)
      const more = (await this.#fill(forms.missing(this.#brief, q.text, claims, l.tried), { signal }) ?? []).filter((t) => !l.tried.some((x) => x.toLowerCase() === t.toLowerCase()))
      l.round++
      if (more.length) { l.searches.push(...more.map((text) => ({ text, tries: 0 }))); this.#save(); return }
    }
    await this.#compare(q, l, signal)
    q.state = notes.length >= 2 ? 'done' : 'thin'
    this.#save()
  }

  async #compare(q: ResearchQuestion, l: Look, signal: AbortSignal): Promise<void> {
    const { ledger, messageId } = this.#o, notes = ledger.notes(messageId, q.id).filter((n) => !n.double), claims = fits(notes.map((n) => n.claim), 2_000)
    if (l.compared || new Set(notes.map((n) => n.page)).size < 2) return
    this.#doing(`Compares what the pages say: ${q.text}`)
    for (const [a, b] of await this.#fill(forms.compare(q.text, claims), { signal }) ?? []) if (notes[a - 1]!.page !== notes[b - 1]!.page) ledger.oppose(messageId, notes[a - 1]!.id, notes[b - 1]!.id)
    l.compared = true
    this.#save()
  }

  async #outline(): Promise<void> {
    this.#doing('Makes an outline')
    const { ledger, messageId } = this.#o, all = this.#r.questions.map((q) => ({ q, claims: ledger.notes(messageId, q.id).filter((n) => !n.double).map((n) => n.claim) })).filter((x) => x.claims.length)
    const made = all.length > 1 || this.#r.size !== 'quick' ? await this.#fill(forms.outline(this.#brief, all.map((x) => ({ text: x.q.text, claims: fits(x.claims, Math.floor(Math.min(6_000, this.#o.main.contextTokens * 0.4) / all.length)).slice(0, 8) })), SIZES[this.#r.size].sections), { hard: true, writer: true }) : null
    const sections: Section[] = (made?.sections ?? []).map((s) => ({ title: s.title, questions: s.questions.map((n) => all[n - 1]!.q.id) }))
    // Nothing that was found gets lost because the outline forgot it.
    for (const { q } of all) if (!sections.some((s) => s.questions.includes(q.id))) sections.push({ title: q.text.replace(/\?\s*$/, ''), questions: [q.id] })
    this.#k.sections = sections
    this.#k.title = made?.title
    this.#shown()
    this.#phase('write')
  }
  #shown(): void { this.#r.sections = this.#k.sections.map((s) => ({ title: s.title, done: !!s.checked })) }

  /** The notes of a section, numbered from 1. What contradicts something says so. */
  #of(s: Section): Note[] {
    // A question that several sections use would be told several times, so each section keeps to its own when it has one.
    const seen = new Set<string>(), own = s.questions.filter((id) => { const first = this.#k.sections.find((x) => x.questions.includes(id)); return first === s || s.questions.length === 1 })
    return (own.length ? own : s.questions).flatMap((id) => this.#o.ledger.notes(this.#o.messageId, id)).filter((n) => !n.double && !seen.has(n.quote) && !!seen.add(n.quote))
  }
  #line(n: Note, i: number, all: Note[], pages: Map<string, Source>): string {
    const p = pages.get(n.page), other = n.against?.map((id) => all.findIndex((x) => x.id === id) + 1).filter((x) => x > 0) ?? []
    return `[${i + 1}] ${n.claim} (${[p?.site, p?.date].filter(Boolean).join(', ')})${n.quote === n.claim ? '' : ` Quote: "${n.quote.slice(0, 300)}"`}${other.length ? ` Contradicts ${other.map((x) => `[${x}]`).join('')}.` : ''}`
  }
  async #write(): Promise<void> {
    const pages = this.#o.ledger.pages(this.#o.messageId), { words } = SIZES[this.#r.size]
    for (const s of this.#k.sections) {
      if (s.text !== undefined) continue
      this.#doing(`Writes: ${s.title}`)
      const from = Date.now(), notes = this.#of(s), form = forms.write(this.#brief, s.title, [], words), room = Math.min(this.#room(this.#o.main, form), 7_000)
      let list = notes.map((n, i) => this.#line(n, i, notes, pages))
      if (list.reduce((n, x) => n + tokensOf(x), 0) > room) list = await this.#condensed(s, list, notes, room)
      s.text = marked(await this.#told(forms.write(this.#brief, s.title, list, Math.min(words, Math.max(60, notes.length * 28)))))
      const t = this.#k.took.sections; t[0]++; t[1] += Date.now() - from
      this.#save()
    }
    this.#phase('check')
  }
  /** Too many notes for one window: they are summed up in parts, and every sentence still knows its notes. */
  async #condensed(s: Section, list: string[], notes: Note[], room: number): Promise<string[]> {
    const out: string[] = []
    for (let rest = list; rest.length;) {
      const part = fits(rest, room).length ? fits(rest, room) : rest.slice(0, 1)
      rest = rest.slice(part.length)
      const text = await this.#fill(forms.condense(s.title, part))
      const good = text ? units(marked(harmless(text))).filter((u) => this.#fault(u, notes) === null).map((u) => u.text) : []
      out.push(...(good.length ? good : fits(part, Math.floor(room / 3))))
    }
    return fits(out, room)
  }

  /** What is wrong with a sentence, as far as the app can tell without a model. null when nothing is. */
  #fault(u: Unit, notes: Note[]): string | null {
    const cites = citesIn(u.text), own = cites.flatMap((n) => notes[n - 1] ?? []), ground = own.map((n) => `${n.quote} ${n.claim}`).join(' '), pages = this.#pages ??= this.#o.ledger.pages(this.#o.messageId)
    if (!cites.length) return 'It has no number of a note.'
    if (own.length < cites.length) return 'It names a note that does not exist.'
    if (!own.every((this.#proved ??= this.#o.ledger.proved(this.#o.messageId)))) return 'The quote does not stand in the page.'
    const held = numbersIn(`${own.map((n) => `${n.quote} ${pages.get(n.page)?.date ?? ''}`).join(' ')} ${this.#k.brief}`), wrong = numbersIn(uncited(u.text)).filter((f) => !known(f, held))
    if (wrong.length) return `The figure ${wrong[0]!.text} is not in the notes it names.`
    return touches(u.text, ground) ? null : 'It says something else than the notes it names.'
  }
  #pages: Map<string, Source> | null = null
  #proved: ((n: Note) => boolean) | null = null
  /** The app looks at every sentence, then a model compares it with its quotes. What fails goes back once, and then it is out. */
  async #checked(s: Section): Promise<void> {
    const notes = this.#of(s), quotes = (u: Unit): string[] => citesIn(u.text).flatMap((n) => notes[n - 1]?.quote ?? [])
    const list = units(harmless(s.text ?? '').split('\n').filter((l) => !/^\s*(?:#|\|)/.test(l)).join('\n')).filter((u) => /[\p{L}\p{N}]/u.test(uncited(u.text)))
    const why = new Map<Unit, string>()
    const weigh = async (some: Unit[]): Promise<void> => {
      const fine: Unit[] = []
      for (const u of some) { const f = this.#fault(u, notes); if (f) why.set(u, f); else { why.delete(u); fine.push(u) } }
      // A few at a time: a small model loses its place in a long list.
      for (let i = 0; i < fine.length; i += 6) {
        const part = fine.slice(i, i + 6), said = await this.#fill(forms.carry(part.map((u) => ({ sentence: uncited(u.text), quotes: quotes(u) }))))
        part.forEach((u, k) => { if (said?.get(k + 1) === false) why.set(u, 'The notes it names do not say this.') })
      }
    }
    await weigh(list)
    const bad = list.filter((u) => why.has(u)), pages = this.#o.ledger.pages(this.#o.messageId)
    for (let i = 0; i < bad.length; i += 4) {
      const part = bad.slice(i, i + 4)
      const near = (u: Unit): string[] => { const own = citesIn(u.text).filter((n) => notes[n - 1]); const pick = own.length ? own : notes.map((n, k) => [k + 1, touches(u.text, `${n.claim} ${n.quote}`) ? 1 : 0] as const).filter(([, x]) => x).slice(0, 3).map(([n]) => n); return pick.map((n) => this.#line(notes[n - 1]!, n - 1, notes, pages)) }
      const said = await this.#fill(forms.mend(part.map((u) => ({ sentence: u.text, notes: near(u), why: why.get(u)! }))))
      for (const [k, u] of part.entries()) { const t = said?.get(k + 1); if (t && !/^\W*out\b/i.test(t)) u.text = harmless(marked(t)).replace(/([^.!?。！？:;])$/u, '$1.'); else u.text = '' }
    }
    const again = bad.filter((u) => u.text)
    await weigh(again)
    const good = list.filter((u) => u.text && !(bad.includes(u) && why.has(u)))
    this.#k.dropped += list.length - good.length
    // When nothing holds, the notes themselves do: each of them stands on its quote.
    const plain = (): string => notes.slice(0, 6).map((n, i) => `- ${n.claim} [${i + 1}]`).join('\n')
    s.text = good.length ? joined(good) : plain()
    s.checked = true
  }

  async #check(): Promise<{ text: string; web: WebFound; stats: AnswerStats }> {
    const { ledger, messageId, numbers, web } = this.#o, pages = ledger.pages(messageId)
    for (const s of this.#k.sections) {
      if (s.checked) continue
      this.#doing(`Checks: ${s.title}`)
      const from = Date.now()
      await this.#checked(s)
      const t = this.#k.took.sections; t[0]++; t[1] += Date.now() - from
      this.#shown()
      this.#save()
    }
    // From here on every number means a page, the same in the whole session.
    const used: { page: Source; n: number; quote: string }[] = [], all = ledger.notes(messageId)
    let free = Math.max(0, ...numbers.values()) + 1
    const number = (n: Note): number => { let u = used.find((x) => x.page.key === n.page); if (!u) { const page = pages.get(n.page)!; u = { page, n: numbers.get(page.key) ?? free++, quote: n.quote }; used.push(u) } return u.n }
    const parts = this.#k.sections.flatMap((s) => {
      const notes = this.#of(s)
      // Two pages that say the same are both named.
      const text = (s.text ?? '').replace(/(?:\[\d{1,4}\])+/g, (m) => [...new Set(citesIn(m).flatMap((i) => { const n = notes[i - 1]; return n ? [number(n), ...all.filter((d) => d.double === n.id && d.page !== n.page).slice(0, 1).map(number)] : [] }))].map((n) => `[${n}]`).join(''))
      return text.trim() ? [{ title: s.title, text }] : []
    })
    this.#doing('Writes the summary')
    const body = parts.map((p) => `${p.title}\n${p.text}`).join('\n\n'), h = headingsFor(languageOf(this.#r.task))
    const short = await this.#summary(body, parts.map((p) => p.text))
    const open = this.#stayedOpen(h, all, number)
    used.sort((a, b) => a.n - b.n)
    const text = [`# ${this.#k.title ?? this.#r.task.split('\n')[0]!.slice(0, 120)}`, `## ${h.summary}\n\n${short}`, ...parts.map((p) => `## ${p.title}\n\n${p.text}`), ...(open.length ? [`## ${h.open}\n\n${open.map((o) => `- ${o}`).join('\n')}`] : []),
      `## ${h.sources}\n\n${used.map(({ n, page: p }) => `- [${n}] ${plain(p.title)}, ${[p.site, p.date, ...(p.excerpt ? [h.excerpt] : [])].filter(Boolean).join(', ')}`).join('\n')}`].join('\n\n')
    const photos = await Promise.all(used.slice(0, 6).map((u) => (u.page.picture ? soon(web.pictures.take({ address: u.page.picture, page: u.page.address, title: u.page.title }, 4_000, (s) => this.#trail.opened.add(s)), 4_500).catch(() => null) : null)))
    this.#o.signal.throwIfAborted()
    const sources = used.map(({ page: p, n, quote }, i): WebSource => ({ n, title: p.title, address: p.address, site: p.site, ...(p.date ? { date: p.date } : {}), ...(p.by ? { by: p.by } : {}), piece: quote.slice(0, 220), ...(photos[i] ? { picture: photos[i]! } : {}) }))
    this.#r.state = 'done'
    this.#r.secondsLeft = 0
    this.#r.sourcesUsed = used.length
    delete this.#r.doing
    return { text, web: { sources, cards: [{ kind: 'links', links: sources.slice(0, 4).map((s) => s.n) }] }, stats: { ...this.#k.stats, ...(this.#trail.asked.size ? { webAsked: [...this.#trail.asked] } : {}), ...(this.#trail.opened.size ? { webOpened: [...this.#trail.opened] } : {}) } }
  }
  async #summary(body: string, parts: string[]): Promise<string> {
    const form = forms.summary(this.#brief, ''), text = fits(body.split('\n'), Math.min(this.#room(this.#o.main, form), 6_000)).join('\n'), held = numbersIn(uncited(body)), cites = new Set(citesIn(body))
    const said = await this.#told(forms.summary(this.#brief, text))
    const lines = body.split('\n')
    // Each sentence has to agree with the sentences of the report that have the same numbers.
    const good = units(marked(harmless(said ?? ''))).filter((u) => { const own = citesIn(u.text); return own.length > 0 && own.every((n) => cites.has(n)) && numbersIn(uncited(u.text)).every((f) => known(f, held)) && touches(u.text, lines.filter((l) => citesIn(l).some((n) => own.includes(n))).join(' ')) }).slice(0, 7)
    // And a model compares it with them: joining facts is where a summary goes wrong.
    const told = units(body), ground = good.map((u) => { const own = citesIn(u.text); return told.filter((x) => citesIn(x.text).some((n) => own.includes(n))).map((x) => uncited(x.text)).sort((a, b) => alike(b, u.text) - alike(a, u.text)).slice(0, 5) })
    const agree = good.length ? await this.#fill(forms.carry(good.map((u, i) => ({ sentence: uncited(u.text), quotes: ground[i]! })))) : null, sound = good.filter((_, i) => agree?.get(i + 1) !== false)
    return whole(sound.map((u) => u.text), parts).join(' ')
  }
  #stayedOpen(h: Headings, all: Note[], number: (n: Note) => number): string[] {
    const told = new Set<string>(), missed = [...new Set(this.#k.missed)]
    const pairs = all.filter((n) => !n.double).flatMap((a) => (a.against ?? []).flatMap((id) => { const b = all.find((x) => x.id === id), key = [a.id, id].sort((x, y) => x - y).join(); if (!b || told.has(key)) return []; told.add(key); return [h.against(`${a.claim} [${number(a)}]`, `${b.claim} [${number(b)}]`)] }))
    return [...(this.#k.narrow ? [h.narrow] : []), ...(this.#k.early ? [h.early] : []), ...this.#r.questions.filter((q) => q.state === 'thin').map((q) => h.thin(q.text)), ...pairs.slice(0, 6), ...(missed.length ? [h.missed(missed.length, missed.slice(0, 6).join('; '))] : []), ...(this.#k.dropped ? [h.dropped(this.#k.dropped)] : [])]
  }
}
/**
 * Somebody who reads only the summary should hear about each part. For a part that no sentence of the summary is about, the first
 * sentence of the part itself steps in: it was checked already.
 */
export function whole(summary: string[], parts: string[]): string[] {
  const told = parts.map((p) => units(p).filter((u) => !u.mark && citesIn(u.text).length > 0))
  const about = summary.map((s) => { const near = told.map((all) => Math.max(0, ...all.map((u) => alike(uncited(u.text), uncited(s))))), most = Math.max(...near); return new Set(near.flatMap((x, i) => (most > 0 && x >= most * 0.6 ? [i] : []))) })
  const out = summary.map((text, i) => ({ text, about: about[i]! }))
  for (const [i, all] of told.entries()) {
    if (out.length >= 6 || out.some((x) => x.about.has(i))) continue
    const first = all.find((u) => u.text.length <= 350)
    if (!first) continue
    const at = out.findIndex((x) => x.about.size > 0 && Math.min(...x.about) > i)
    out.splice(at < 0 ? out.length : at, 0, { text: first.text, about: new Set([i]) })
  }
  return out.map((x) => x.text)
}
const plain = (s: string): string => harmless(s).replace(/[\[\]*_`#|<>]/g, ' ').replace(/\s+/g, ' ').trim()
