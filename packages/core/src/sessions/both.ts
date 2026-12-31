import { randomUUID } from 'node:crypto'
import type { AnswerStats, Both, Effort, EventBody, Message } from '@app/shared'
import type { Answer, Turn } from '../engine/engine.ts'
import { message } from '../util/text.ts'
import { saidIn } from './bring.ts'

interface Side { modelId: string; name: string; effort: Effort; contextTokens: number; state: Both['sides'][0]['state']; text: string; thinking: string; why?: string; stats?: AnswerStats }
export interface KeptBoth { sessionId: string; /** The id its question gets in the chat. */ asked: string; text: string; sides: [Side, Side] }
export interface BothOptions {
  read: () => KeptBoth[] | null
  write: (all: KeptBoth[]) => void
  onChange: (sessionId: string, both: Both | null) => void
  has: (sessionId: string) => boolean
  messages: (sessionId: string) => Message[]
  working: (sessionId: string) => boolean
  ask: (to: Pick<Side, 'modelId' | 'effort' | 'contextTokens'> & { sessionId: string }, turns: Turn[], signal: AbortSignal, onText: (d: { text?: string; again?: true }) => void) => Promise<Answer>
  /** Both run at once when one of them is elsewhere. */
  elsewhere: (modelId: string) => boolean
  /** Puts the question and the answer into the chat, together. */
  put: (sessionId: string, text: string, events: EventBody[]) => void
  learn: (text: string, better: Side, other: Side) => void
}
const MOST = 20
/** What was said before, as far as it fits into the window of this model. The newest counts most. */
export function turnsFor(all: Message[], text: string, contextTokens: number, system: string): Turn[] {
  const said = saidIn(all.filter((m) => m.state !== 'streaming'))
  let room = Math.max(2_000, contextTokens * 1.6 - text.length), from = said.length
  while (from > 0 && room - said[from - 1]!.text.length > 0) room -= said[--from]!.text.length
  // It begins with a message of the user, as every model expects.
  while (from < said.length && said[from]!.role !== 'user') from++
  return [{ role: 'system', content: system }, ...said.slice(from).map((m): Turn => ({ role: m.role, content: m.text })), { role: 'user', content: text }]
}

/** Two answers to one question, without tools. The chat itself stays as it was until the user takes one. */
export class BothAsked {
  #o: BothOptions
  #all: Map<string, KeptBoth>
  #open = new Map<string, AbortController>()
  #later = new Map<string, NodeJS.Timeout>()
  constructor(o: BothOptions) {
    this.#o = o
    this.#all = new Map((o.read() ?? []).map((b) => [b.sessionId, b]))
    for (const b of this.#all.values()) for (const s of b.sides) if (s.state === 'working' || s.state === 'waiting') Object.assign(s, { state: 'stopped', why: 'The app was closed while it answered.' })
  }
  get(sessionId: string): Both | null { const b = this.#here(sessionId); return b ? this.#shown(b) : null }
  /** The app may have been closed right after one was taken. Then the question stands in the chat already, and must not come in twice. */
  #here(sessionId: string): KeptBoth | null {
    const b = this.#all.get(sessionId)
    if (b && !this.#open.has(sessionId) && this.#o.has(sessionId) && this.#o.messages(sessionId).some((m) => m.id === b.asked)) { this.drop(sessionId); return null }
    return b ?? null
  }
  busy(sessionId: string): boolean { return this.#open.has(sessionId) }
  ask(sessionId: string, text: string, two: [Pick<Side, 'modelId' | 'name' | 'effort' | 'contextTokens'>, Pick<Side, 'modelId' | 'name' | 'effort' | 'contextTokens'>], system: string): Both {
    if (this.#here(sessionId)) throw new Error('Two answers wait here already. Take one of them first, or neither.')
    if (this.#o.working(sessionId)) throw new Error('This chat is still answering. Wait until it is finished, or stop it.')
    if (this.#all.size >= MOST) throw new Error('Too many questions to two models wait for your choice. Decide about the old ones first.')
    const side = (s: Pick<Side, 'modelId' | 'name' | 'effort' | 'contextTokens'>): Side => ({ ...s, state: 'waiting', text: '', thinking: '' })
    const b: KeptBoth = { sessionId, asked: randomUUID(), text, sides: [side(two[0]), side(two[1])] }, abort = new AbortController(), before = this.#o.messages(sessionId)
    this.#all.set(sessionId, b); this.#open.set(sessionId, abort); this.#save(b)
    const one = async (s: Side): Promise<void> => {
      if (abort.signal.aborted) return
      s.state = 'working'; this.#tell(b)
      try {
        const a = await this.#o.ask({ ...s, sessionId }, turnsFor(before, text, s.contextTokens, system), abort.signal, (d) => { if (d.again) s.text = ''; if (d.text) s.text += d.text; this.#soon(b) })
        if (!a.text.trim()) throw new Error('It gave no answer.')
        Object.assign(s, { state: 'done', text: a.text, thinking: a.thinking, stats: a.stats })
      } catch (e) { Object.assign(s, abort.signal.aborted ? { state: 'stopped' } : { state: 'failed', why: message(e) }) }
      if (this.#all.get(sessionId) === b) this.#save(b)
    }
    const run = async (): Promise<void> => { if (b.sides.some((s) => this.#o.elsewhere(s.modelId))) await Promise.all(b.sides.map(one)); else for (const s of b.sides) await one(s) }
    void run().finally(() => {
      if (this.#open.get(sessionId) === abort) this.#open.delete(sessionId)
      for (const s of b.sides) if (s.state === 'waiting') s.state = 'stopped'
      if (this.#all.get(sessionId) === b) this.#save(b)
    })
    return this.#shown(b)
  }
  stop(sessionId: string): void { this.#open.get(sessionId)?.abort() }
  take(sessionId: string, side: 0 | 1): void {
    const b = this.#here(sessionId), s = b?.sides[side]
    if (!b || !s) throw new Error('These answers are no longer there.')
    if (s.state === 'working' || s.state === 'waiting') throw new Error('This answer is not finished yet.')
    if (!s.text.trim()) throw new Error('This one has no answer to take.')
    if (this.#o.working(sessionId)) throw new Error('This chat is still answering. Wait until it is finished, or stop it.')
    const messageId = randomUUID(), whole = s.state === 'done' && s.stats
    this.#o.put(sessionId, b.text, [{ type: 'message.user', messageId: b.asked, text: b.text, from: 'window' }, { type: 'answer.started', messageId, modelId: s.modelId, effort: s.effort }, whole ? { type: 'answer.done', messageId, text: s.text, thinking: s.thinking, stats: s.stats! } : { type: 'answer.stopped', messageId, text: s.text, thinking: s.thinking }])
    const other = b.sides[side ? 0 : 1]
    this.drop(sessionId)
    if (whole && other.state === 'done') this.#o.learn(b.text, s, other)
  }
  drop(sessionId: string): void { this.stop(sessionId); this.#open.delete(sessionId); if (!this.#all.delete(sessionId)) return; this.#write(); clearTimeout(this.#later.get(sessionId)); this.#later.delete(sessionId); this.#o.onChange(sessionId, null) }
  close(): void { for (const a of this.#open.values()) a.abort(); for (const t of this.#later.values()) clearTimeout(t); this.#later.clear() }

  #shown(b: KeptBoth): Both { const side = (s: Side): Both['sides'][0] => ({ state: s.state, text: s.text, modelId: s.modelId, name: s.name, ...(s.why ? { why: s.why } : {}), ...(s.stats ? { seconds: s.stats.seconds } : {}) }); return { sessionId: b.sessionId, text: b.text, sides: [side(b.sides[0]), side(b.sides[1])] } }
  #write(): void { this.#o.write([...this.#all.values()].filter((b) => this.#o.has(b.sessionId))) }
  #save(b: KeptBoth): void { this.#write(); this.#tell(b) }
  #tell(b: KeptBoth): void { clearTimeout(this.#later.get(b.sessionId)); this.#later.delete(b.sessionId); if (this.#all.get(b.sessionId) === b) this.#o.onChange(b.sessionId, this.#shown(b)) }
  /** Words come many times a second, and the window gets all of them each time. */
  #soon(b: KeptBoth): void { if (!this.#later.has(b.sessionId)) this.#later.set(b.sessionId, setTimeout(() => this.#tell(b), 150)) }
}
