import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { AppEvent, Message, RanCheck, TrySide, TwoTries } from '@app/shared'
import { dropCopy, lookCopy, type KeptCopy } from '../plan/copy.ts'
import { message } from '../util/text.ts'

interface Side { sessionId: string; modelId: string; name: string; copy: KeptCopy; began?: true }
export interface KeptTries { id: string; sessionId: string; text: string; sides: Side[]; inTurn?: true; taken?: string }
export interface TriesOptions {
  read: () => KeptTries[] | null
  write: (all: KeptTries[]) => void
  /** A copy of the project of this chat, and a chat in it with this model. */
  make: (sessionId: string, modelId: string, title: string) => Promise<{ sessionId: string; copy: KeptCopy }>
  /** Deletes a chat nothing was said in. */
  forget: (sessionId: string) => void
  /** Sends the task, when `still` says so right before. Ends when the answer has ended. */
  begin: (sessionId: string, text: string, still: () => boolean) => Promise<void>
  stop: (sessionId: string) => void
  working: (sessionId: string) => boolean
  has: (sessionId: string) => boolean
  messages: (sessionId: string) => Message[]
  ran: (sessionId: string) => RanCheck[]
  name: (modelId: string) => string
  /** Runs on another computer, so it doesn't need this one for itself. */
  elsewhere: (modelId: string) => boolean
  onChange: (sessionId: string) => void
}
const MOST = 30

/** Two models, or one of them twice, do the same task in two copies. The project itself changes only when the user takes one over. */
export class Tries {
  #o: TriesOptions
  /** What this run of the app is busy with, each time with a sign of its own, so one that was stopped can't go on beside the next. */
  #going = new Map<string, symbol>()
  #closed = false
  #making = new Set<string>()
  constructor(o: TriesOptions) { this.#o = o }
  /** Nothing more begins, because the app ends. Before the answers are stopped, or the second try would begin as soon as the first one is. */
  close(): void { this.#closed = true; this.#going.clear() }
  /** Written down as begun, but the app was closed or stopped before the task was sent. So nothing has happened in it yet. */
  #begun(s: Side): boolean { return s.began === true && (!this.#o.has(s.sessionId) || this.#o.working(s.sessionId) || this.#o.messages(s.sessionId).length > 0) }

  #all(): KeptTries[] { return this.#o.read() ?? [] }
  #one(id: string): KeptTries { const t = this.#all().find((x) => x.id === id); if (!t) throw new Error('These tries are no longer there.'); return t }
  #keep(t: KeptTries): void { const all = this.#all(); this.#o.write(all.some((x) => x.id === t.id) ? all.map((x) => (x.id === t.id ? t : x)) : [...all, t]); this.#tell(t) }
  #tell(t: KeptTries): void { for (const id of [t.sessionId, ...t.sides.map((s) => s.sessionId)]) this.#o.onChange(id) }
  #of(sessionId: string): KeptTries | undefined { return this.#all().findLast((t) => t.sessionId === sessionId || t.sides.some((s) => s.sessionId === sessionId)) }

  /** This chat is one of two that try the same. */
  side(sessionId: string): boolean { return this.#all().some((t) => t.sides.some((s) => s.sessionId === sessionId)) }
  /** The sides change by themselves, and the chat it began in has to hear of that. */
  onEvent(e: AppEvent): void {
    if (!['answer.started', 'answer.done', 'answer.failed', 'answer.stopped', 'tool.asked', 'tool.answered', 'answer.changed'].includes(e.type)) return
    const t = this.#all().find((x) => x.sides.some((s) => s.sessionId === e.sessionId))
    if (t) this.#o.onChange(t.sessionId)
  }
  async start(sessionId: string, text: string, models: [string, string]): Promise<TwoTries> {
    if (this.#all().some((t) => t.sessionId === sessionId) || this.#making.has(sessionId)) throw new Error('This chat has two tries already. Decide about them first.')
    if (this.#all().length >= MOST) throw new Error('There are too many tries. Decide about the old ones first.')
    this.#making.add(sessionId)
    const sides: Side[] = []
    try {
      for (const [i, modelId] of models.entries()) { const made = await this.#o.make(sessionId, modelId, `try ${i + 1}`); sides.push({ ...made, modelId, name: this.#o.name(modelId) }) }
      const t: KeptTries = { id: randomUUID(), sessionId, text, sides, ...(models.some((m) => this.#o.elsewhere(m)) ? {} : { inTurn: true as const }) }
      this.#keep(t)
      void this.#run(t.id)
      return await this.#shown(t)
    } catch (e) {
      // Nothing has happened in them yet, so nothing is lost.
      if (!this.#all().some((t) => t.sides.some((s) => s.sessionId === sides[0]?.sessionId))) for (const s of sides) { this.#o.forget(s.sessionId); await dropCopy(s.copy, { files: 0, commits: 0 }).catch((x: unknown) => console.error('tries:', message(x))) }
      throw e
    } finally { this.#making.delete(sessionId) }
  }
  async #run(id: string): Promise<void> {
    if (this.#closed || this.#going.has(id)) return
    const mine = Symbol(id), still = (): boolean => this.#going.get(id) === mine
    this.#going.set(id, mine)
    const side = async (i: number): Promise<void> => {
      const t = this.#all().find((x) => x.id === id), s = t?.sides[i]
      if (!t || !s || this.#begun(s) || !still() || !this.#o.has(s.sessionId)) return
      this.#keep({ ...t, sides: t.sides.map((x, n) => (n === i ? { ...x, began: true as const } : x)) })
      await this.#o.begin(s.sessionId, t.text, still).catch((e: unknown) => console.error('tries:', message(e)))
    }
    try { if (this.#one(id).inTurn) { await side(0); await side(1) } else await Promise.all([side(0), side(1)]) } finally { if (still()) this.#going.delete(id); const t = this.#closed ? undefined : this.#all().find((x) => x.id === id); if (t) this.#tell(t) }
  }
  go(id: string): void { this.#one(id); void this.#run(id) }
  /** Also the one that has not begun yet doesn't begin any more. */
  stop(id: string): void { const t = this.#one(id); this.#going.delete(id); for (const s of t.sides) if (this.#o.has(s.sessionId)) this.#o.stop(s.sessionId); this.#tell(t) }

  async #side(s: Side): Promise<TrySide> {
    const here = existsSync(s.copy.folder), copy = here ? await lookCopy(s.copy).catch(() => null) : null, known = this.#o.has(s.sessionId), last = known ? this.#o.messages(s.sessionId).findLast((m) => m.role === 'assistant') : undefined
    const asks = last?.steps?.some((x) => x.calls.some((c) => c.state === 'asking'))
    const state: TrySide['state'] = !last ? (this.#begun(s) && !(known && this.#o.working(s.sessionId)) ? 'stopped' : known && this.#o.working(s.sessionId) ? 'working' : 'waiting') : last.state === 'streaming' ? (asks ? 'asks' : 'working') : last.state === 'failed' ? 'failed' : last.state === 'stopped' ? 'stopped' : 'done'
    return {
      sessionId: s.sessionId, modelId: s.modelId, name: s.name, state, files: copy?.files ?? [], commits: copy?.commits ?? 0, ran: known && here ? this.#o.ran(s.sessionId) : [],
      ...(last?.stats?.seconds ? { seconds: Math.round(last.stats.seconds) } : {}), says: (last && last.state !== 'streaming' ? last.text : '').slice(0, 1_200), ...(here ? {} : { gone: true as const }),
    }
  }
  async #shown(t: KeptTries): Promise<TwoTries> {
    const rests = !this.#going.has(t.id) && t.sides.some((s) => !this.#begun(s))
    return { id: t.id, sessionId: t.sessionId, text: t.text, sides: await Promise.all(t.sides.map((s) => this.#side(s))), ...(t.inTurn ? { inTurn: true as const } : {}), ...(rests ? { rests: true as const } : {}), ...(t.taken ? { taken: t.taken } : {}) }
  }
  async get(sessionId: string): Promise<TwoTries | null> { const t = this.#of(sessionId); return t ? this.#shown(t) : null }

  /** `take` brings the copy of this chat into the project, with all its own looks. */
  async take(id: string, sessionId: string, take: () => Promise<{ files: number }>): Promise<{ files: number }> {
    const t = this.#one(id)
    if (!t.sides.some((s) => s.sessionId === sessionId)) throw new Error('This is none of the two tries.')
    if (t.taken) throw new Error('One of them was taken over already.')
    const r = await take()
    this.#keep({ ...this.#one(id), taken: sessionId })
    return r
  }
  /** Gives back the folders that are gone. When one can't be deleted, the rest stays known. */
  async end(id: string, sure: { files: number; commits: number }[]): Promise<string[]> {
    const t = this.#one(id)
    if (this.#going.has(id) || t.sides.some((s) => this.#o.working(s.sessionId))) throw new Error('One of them is still working. Stop it first, or wait.')
    // Both are looked at before the first is deleted.
    for (const [i, s] of t.sides.entries()) if (existsSync(s.copy.folder)) { const now = await lookCopy(s.copy); if (now.files.length !== sure[i]?.files || now.commits !== sure[i]?.commits) throw new Error('Something changed in a copy since you looked. Look again first.') }
    for (const [i, s] of t.sides.entries()) await dropCopy(s.copy, sure[i]!)
    this.#o.write(this.#all().filter((x) => x.id !== id))
    this.#tell(t)
    return t.sides.map((s) => s.copy.folder)
  }
}
