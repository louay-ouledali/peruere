import { RESEARCH_SOURCES, type AppEvent, type EventBody, type Half, type Message, type Mix, type Research, type ResearchCard, type ResearchGuess, type ResearchSize, type Session } from '@app/shared'
import type { DatabaseSync } from 'node:sqlite'
import { Halted, type Answer, type Turn } from '../engine/engine.ts'
import { sentWith } from '../connector/wire.ts'
import { aloneBecause } from '../mix/alone.ts'
import { withoutKeys } from '../mix/keys.ts'
import { share, strongAlone } from '../mix/shares.ts'
import { message } from '../util/text.ts'
import type { Web } from '../web/web.ts'
import { keyOf, Ledger } from './ledger.ts'
import { begun, Run, SIZES, type Kept, type RunOptions, type Who } from './run.ts'

/** How the answer that holds the report is run by the chat. `work` gives back the events that end it. */
type Lead = (sessionId: string, to: { text: string; from: 'window' | 'phone' | 'schedule'; schedule?: { id: string; title: string }; first: (messageId: string) => EventBody } | { messageId: string }, work: (messageId: string, signal: AbortSignal) => Promise<EventBody[]>) => { messageId: string; finished: Promise<void> }
export interface ResearchesOptions {
  db: DatabaseSync
  web: Web
  session: (id: string) => Session
  /** The events of a session that still count. */
  events: (id: string) => AppEvent[]
  messages: (id: string) => Message[]
  write: (sessionId: string, e: EventBody) => void
  lead: Lead
  ask: (who: Who & { sessionId: string }, turns: Turn[], o: { room: number; hard: boolean; signal: AbortSignal; session: Session }) => Promise<Answer>
  small: (beside: string) => Promise<Who | null>
  elsewhere: (modelId: string) => boolean
  /** What it is asked can leave this computer. */
  reaches: (modelId: string) => boolean
  /** What these tokens would cost with a model, or null when nobody knows. */
  worth?: (modelId: string, u: { read: number; cached: number; written: number }) => number | null
  /** Tokens per second, when they were measured. */
  speed: (modelId: string) => { read: number; write: number } | null
  /** The web is on for all and for this session. */
  allowed: (s: Session) => boolean
  now?: () => Date
  space?: number
  patience?: number
  slow?: number
}
/** Longer than this nobody waits for one answer of the strong half of a pair. */
const STRONG_MS = 10 * 60_000
const HOW: ResearchSize[] = ['quick', 'normal', 'deep']
const day = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Deep research: begins runs, stops them, goes on with them, and passes on what the user says in the middle. */
export class Researches {
  #o: ResearchesOptions
  #ledger: Ledger
  #running = new Map<string, { run: Run | null; early: boolean }>()
  /** Agreed to in an answer that is still being written. */
  #next = new Map<string, { messageId: string; task: string; size: ResearchSize }>()
  constructor(o: ResearchesOptions) { this.#o = o; this.#ledger = new Ledger(o.db) }

  /** Counted from what each step reads and writes. Thinking, slow sites and services that rest make it longer. */
  guess(modelId: string | null, effort: Session['effort'], size: ResearchSize): number | null {
    const v = modelId ? this.#o.speed(modelId) : null
    if (!v) return null
    const { questions, rounds, sections, words } = SIZES[size], pages = RESEARCH_SOURCES[size], think = effort === 'off' ? 0 : effort === 'short' ? 200 : effort === 'low' ? 500 : 2_500
    const call = (reads: number, writes: number): number => reads / v.read + writes / v.write
    return Math.round(pages * (call(3_600, 260) + 3) + questions * (rounds + 1) * (call(900, 50) + call(700, 30) + 6) + 3 * call(900, 250 + think) + sections * (call(2_500, words * 1.6 + think) + call(2_500, 90) + call(1_200, 150)))
  }
  guesses(s: Pick<Session, 'modelId' | 'effort'>): ResearchGuess[] { return HOW.map((size) => ({ size, sources: RESEARCH_SOURCES[size], seconds: this.guess(s.modelId, s.effort, size) })) }
  card(s: Session, task: string, size: ResearchSize): ResearchCard { this.check(s); return { task, size, guesses: this.guesses(s) } }
  check(s: Session): void {
    if (s.kind !== 'chat') throw new Error('A research needs a chat of its own. Start one in a new chat.')
    if (!s.modelId) throw new Error('Choose a model for this chat first.')
    if (!this.#o.allowed(s)) throw new Error('The web is turned off, and a research needs it. Turn it on first.')
  }

  /** Works without a window. `alone`: it asks nothing and takes its own plan. */
  start(sessionId: string, task: string, size: ResearchSize, o: { alone?: boolean; from?: 'window' | 'phone' | 'schedule'; schedule?: { id: string; title: string } } = {}): { messageId: string; finished: Promise<void> } {
    const s = this.#o.session(sessionId)
    this.check(s)
    const kept = begun(task.trim(), size, !!o.alone || !!o.schedule)
    if (o.schedule) kept.since = Date.now()
    kept.research.secondsLeft = this.guess(s.modelId, s.effort, size)
    return this.#lead(s, { text: kept.research.task, from: o.schedule ? 'schedule' : o.from ?? 'window', ...(o.schedule ? { schedule: o.schedule } : {}), first: (messageId) => { this.#ledger.save(messageId, sessionId, kept); return { type: 'research.changed', messageId, research: structuredClone(kept.research) } } })
  }
  goOn(sessionId: string, early = false): { messageId: string; finished: Promise<void> } {
    const s = this.#o.session(sessionId), m = this.#paused(sessionId)
    this.check(s)
    return this.#lead(s, { messageId: m.id }, early)
  }
  #paused(sessionId: string): Message {
    if (this.#running.has(sessionId)) throw new Error('This research is running already.')
    const m = this.#o.messages(sessionId).findLast((x) => x.research?.state === 'paused')
    if (!m) throw new Error('There is no research here that could go on.')
    return m
  }
  answer(sessionId: string, answers: string[]): void { this.#run(sessionId).answers(answers) }
  plan(sessionId: string, questions: string[]): void { this.#run(sessionId).planned(questions) }
  say(sessionId: string, text: string): void {
    const r = this.#running.get(sessionId)
    if (r?.run) return r.run.say(text)
    const m = this.#paused(sessionId), kept = this.#ledger.load<Kept>(m.id)
    if (!kept) throw new Error('What this research had read is gone, so it can\'t go on. Start a new one.')
    kept.research.wishes.push(text)
    this.#ledger.save(m.id, sessionId, kept)
    this.#o.write(sessionId, { type: 'research.changed', messageId: m.id, research: { ...m.research!, wishes: kept.research.wishes } })
  }
  finish(sessionId: string): { finished: Promise<void> } | null {
    if (this.#running.has(sessionId)) { this.#run(sessionId).finish(); return null }
    if (!this.#ledger.notes(this.#paused(sessionId).id).length) throw new Error('Nothing useful was read yet, so there is nothing to write about.')
    return this.goOn(sessionId, true)
  }
  #run(sessionId: string): Run { const r = this.#running.get(sessionId)?.run; if (!r) throw new Error('No research is running here right now.'); return r }

  /** The user agreed to what the model of this chat proposed. It begins when that answer is finished. */
  after(sessionId: string, messageId: string, task: string, size: ResearchSize): void { this.#next.set(sessionId, { messageId, task, size }) }
  onEvent(e: AppEvent): void {
    if (e.type === 'session.deleted') { this.#next.delete(e.sessionId); this.#ledger.forget(e.sessionId); return }
    if (e.type !== 'answer.done' && e.type !== 'answer.stopped' && e.type !== 'answer.failed') return
    const next = this.#next.get(e.sessionId)
    if (next?.messageId !== e.messageId) return
    this.#next.delete(e.sessionId)
    // Whoever stops the answer doesn't want what comes after it either.
    if (e.type === 'answer.stopped') return
    queueMicrotask(() => { try { this.start(e.sessionId, next.task, next.size).finished.catch((x: unknown) => console.error('research:', message(x))) } catch (x) { console.error('research:', message(x)) } })
  }
  /** A finished report the way a file needs it, the newest one when no message is named. */
  paper(sessionId: string, messageId?: string): { title: string; text: string } {
    const m = this.#o.messages(sessionId).findLast((x) => x.research?.state === 'done' && x.state === 'done' && !!x.text && (!messageId || x.id === messageId))
    if (!m) throw new Error(messageId ? 'There is no finished report in this message.' : 'There is no finished report in this chat.')
    const links = new Map(m.web?.sources.map((s) => [s.n, s.address])), whole = /^# (.+)$/m.exec(m.text)?.[1]?.trim() || m.research!.task
    const letters = [...whole.replace(/\s+/g, ' ')], cut = letters.slice(0, 60).join('')
    // In a file nobody can press a number, so the addresses stand in the list of sources.
    return { title: (letters.length > 60 ? cut.replace(/^(.{30,}) \S*$/su, '$1') : cut).replace(/[\s,;:.\-–(]+$/u, '') || 'Report', text: m.text.replace(/^- \[(\d+)\] (.*)$/gm, (all, n: string) => (links.has(Number(n)) ? `${all}, ${links.get(Number(n))!}` : all)) }
  }

  #lead(s: Session, to: Parameters<Lead>[1], early = false): { messageId: string; finished: Promise<void> } {
    const here: { run: Run | null; early: boolean } = { run: null, early }
    const led = this.#o.lead(s.id, to, async (messageId, signal) => {
      this.#running.set(s.id, here)
      try { return await this.#work(s, messageId, signal, here) } finally { this.#running.delete(s.id) }
    })
    return led
  }
  async #work(s: Session, messageId: string, signal: AbortSignal, here: { run: Run | null; early: boolean }): Promise<EventBody[]> {
    const { web } = this.#o, kept = this.#ledger.load<Kept>(messageId)
    if (!kept) {
      const old = this.#o.messages(s.id).find((m) => m.id === messageId)?.research
      return [...(old ? [{ type: 'research.changed' as const, messageId, research: { ...old, state: 'failed' as const } }] : []), { type: 'answer.failed', messageId, text: '', error: 'What this research had read is gone, so it can\'t go on. Start a new one.' }]
    }
    if (here.early && kept.research.phase === 'read') kept.early = true
    const strong: Who = { modelId: s.modelId!, contextTokens: s.contextTokens }, { pair } = s, light: Who | null = pair ? { modelId: pair.light, contextTokens: pair.contextTokens } : null
    // Writing needs the notes, and those quote pages. When only words may leave, the strong one makes the plan and sees nothing else.
    const words = pair?.leaves === 'words', main = light && words ? light : strong
    let mix: Omit<Mix, 'pieces'> | null = pair ? (words ? { by: 'light', chosen: 'app', why: 'The strong one plans. The light one reads and writes, so no page is sent on.' } : { by: 'strong', chosen: 'app', why: 'The strong one plans and writes, and the light one reads.' }) : null
    if (mix) this.#o.write(s.id, { type: 'answer.mixed', messageId, modelId: main.modelId, mix })
    const ask: RunOptions['ask'] = async (who, turns, o) => {
      const go = (to: Who, signal = o.signal): Promise<Answer> => this.#o.ask({ ...to, sessionId: `${s.id} research` }, pair && this.#o.reaches(to.modelId) ? withoutKeys(turns) : turns, { ...o, signal, session: s })
      if (!pair || !light) return go(who)
      let half: Half = who.modelId === strong.modelId && !mix?.alone ? 'strong' : 'light', a: Answer
      if (half === 'strong') try {
        a = await go(strong, AbortSignal.any([o.signal, AbortSignal.timeout(STRONG_MS)]))
        // An empty answer to a question it could think about is asked again without thinking, by the run.
        share(kept.stats, half, strong.modelId, a.stats)
        return a
      } catch (e) {
        if (o.signal.aborted || e instanceof Halted) throw e
        mix = { ...mix!, by: 'light', alone: aloneBecause(e) }; half = 'light'
        const went = sentWith(e); if (went.length) kept.stats.sentTo = [...new Set([...(kept.stats.sentTo ?? []), ...went])]
        this.#o.write(s.id, { type: 'answer.mixed', messageId, modelId: light.modelId, mix })
      }
      a = await go(light)
      share(kept.stats, half, light.modelId, a.stats)
      return a
    }
    const change = (research: Research): void => this.#o.write(s.id, { type: 'research.changed', messageId, research })
    // The window hears at once that it goes on, before a model is loaded.
    kept.research.state = kept.research.asks || (kept.research.phase === 'plan' && kept.research.questions.length && !kept.alone) ? 'needs-you' : 'working'
    const options: Omit<RunOptions, 'reader' | 'wide'> = {
      web, ledger: this.#ledger, kept, messageId, sessionId: s.id, signal, main, ...(light ? { planner: strong, sparing: true } : {}), onChange: change, numbers: this.#numbers(s.id, messageId), guess: () => this.guess(s.modelId, s.effort, kept.research.size),
      ask, day: () => day(this.#o.now?.() ?? new Date()), space: this.#o.space ?? 6_000, ...(this.#o.patience !== undefined ? { patience: this.#o.patience } : {}), ...(this.#o.slow ? { slow: this.#o.slow } : {}),
    }
    const run = new Run({ ...options, get reader() { return reader }, get wide() { return wide } })
    let reader = main, wide = this.#o.elsewhere(main.modelId)
    here.run = run
    change(structuredClone(kept.research))
    try {
      const small = light ?? await this.#o.small(main.modelId).catch(() => null)
      if (small) { reader = small; wide = this.#o.elsewhere(small.modelId) }
      const { text, web: found, stats } = await run.go()
      const alone = pair && strongAlone(stats.shares, (u) => this.#o.worth?.(strong.modelId, u) ?? null)
      if (typeof alone === 'number') stats.strongAloneUsd = alone
      this.#ledger.save(messageId, s.id, run.kept)
      this.#ledger.lighten(messageId)
      return [{ type: 'research.changed', messageId, research: structuredClone(run.kept.research) }, { type: 'answer.done', messageId, text, thinking: '', stats, web: found }]
    } catch (e) {
      const { doing: _, ...research } = structuredClone(run.kept.research)
      // Of a session that was deleted meanwhile nothing may come back. And when the app is closing, the last step is saved already.
      try { this.#o.session(s.id); this.#ledger.save(messageId, s.id, run.kept) } catch { /* nothing to keep */ }
      const paused: EventBody = { type: 'research.changed', messageId, research: { ...research, state: 'paused' } }
      return signal.aborted ? [paused, { type: 'answer.stopped', messageId, text: '', thinking: '' }] : [paused, { type: 'answer.failed', messageId, text: '', error: message(e), ...(e instanceof Halted ? { halt: e.halt } : {}) }]
    }
  }
  /** Numbers that mean a page in this session already. */
  #numbers(sessionId: string, messageId: string): Map<string, number> {
    const out = new Map<string, number>()
    for (const e of this.#o.events(sessionId)) if ((e.type === 'tool.done' || (e.type === 'answer.done' && e.messageId !== messageId)) && e.web) for (const x of e.web.sources) out.set(keyOf(x.address), x.n)
    return out
  }
}

/** The research as the model of one answer can use it. */
export class ResearchDesk {
  #all: Researches
  #session: Session
  #messageId: string
  constructor(all: Researches, session: Session, messageId: string) { this.#all = all; this.#session = session; this.#messageId = messageId }
  card(task: string, size: ResearchSize): ResearchCard { return this.#all.card(this.#session, task, size) }
  begin(card: ResearchCard, instead?: { task: string; size: ResearchSize }): string {
    const { task, size } = instead ?? card
    this.#all.after(this.#session.id, this.#messageId, task, size)
    return `The user agreed. The research begins as soon as you finish this answer, and the report comes as a message of its own in this chat.${instead ? ` They changed it first: a ${size} research about "${task.slice(0, 300)}".` : ''} Say so in one sentence and stop. Don't search or answer the task yourself.`
  }
  async save(name: string, files: { make(name: string, content: string, d: { max: number; signal: AbortSignal }): Promise<string> }, d: { max: number; signal: AbortSignal }): Promise<string> {
    return files.make(name, this.#all.paper(this.#session.id).text, d)
  }
}
