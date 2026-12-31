import { randomUUID } from 'node:crypto'
import { MORE_LIMITS, type AppEvent, type MoreWords } from '@app/shared'
import { message } from '../util/text.ts'

export type KeptMore = Record<string, MoreWords[]>
interface MoreOptions {
  read: () => KeptMore | null
  write: (all: KeptMore) => void
  onChange: (sessionId: string, words: MoreWords[]) => void
  /** An answer or a plan is under way there. */
  working: (sessionId: string) => boolean
  send: (sessionId: string, text: string) => Promise<unknown>
  /** What already stands in the log of a chat. */
  events: (sessionId: string) => AppEvent[]
  every?: number
}
/** So long it looks often whether the chat is free, and then once a second. */
const OFTEN = 50

/** Words of the user that wait for the next step of an answer. Only the log says what arrived: they leave this list when they stand in there. */
export class More {
  #o: MoreOptions
  #all: KeptMore
  #closed = false
  #sending = new Set<string>()
  constructor(o: MoreOptions) {
    this.#o = o; this.#all = o.read() ?? {}
    // Nothing goes on by itself after the app was closed.
    for (const [id, words] of Object.entries(this.#all)) {
      const there = new Set(o.events(id).flatMap((e) => (e.type === 'message.added' ? [e.id] : []))), left = words.filter((w) => !there.has(w.id))
      if (left.length) this.#all[id] = left.map((w) => ({ ...w, held: true })); else delete this.#all[id]
    }
  }
  close(): void { this.#closed = true }
  get(sessionId: string): MoreWords[] { return this.#all[sessionId] ?? [] }
  /** Those the running answer may take along. */
  next(sessionId: string): MoreWords[] { return this.#sending.has(sessionId) ? [] : this.get(sessionId).filter((w) => !w.held) }

  async add(sessionId: string, text: string): Promise<MoreWords[]> {
    const words = text.trim()
    if (!words) throw new Error('Write a message first.')
    if (!this.#o.working(sessionId) && !this.#sending.has(sessionId)) { await this.#o.send(sessionId, words); return this.get(sessionId) }
    if (this.get(sessionId).length >= MORE_LIMITS.waiting) throw new Error('Enough is waiting already. Let the AI answer first.')
    this.#put(sessionId, [...this.get(sessionId), { id: randomUUID(), text: words, at: new Date().toISOString() }])
    return this.get(sessionId)
  }
  take(sessionId: string, id: string): { text: string } {
    const w = this.get(sessionId).find((x) => x.id === id)
    if (!w || this.#sending.has(sessionId)) throw new Error('The AI has it already.')
    this.#put(sessionId, this.get(sessionId).filter((x) => x !== w))
    return { text: w.text }
  }
  async send(sessionId: string): Promise<void> {
    const words = this.get(sessionId)
    if (!words.length || this.#sending.has(sessionId)) return
    if (this.#o.working(sessionId)) { this.#put(sessionId, words.map(({ held: _, ...w }) => w)); return }
    this.#sending.add(sessionId)
    const sent = new Set(words.map((w) => w.id))
    try {
      await this.#o.send(sessionId, words.map((w) => w.text).join('\n\n'))
      this.#put(sessionId, this.get(sessionId).filter((w) => !sent.has(w.id)))
    } finally { this.#sending.delete(sessionId) }
  }

  onEvent(e: AppEvent): void {
    const words = this.#all[e.sessionId]
    if (!words) return
    if (e.type === 'message.added') this.#put(e.sessionId, words.filter((w) => w.id !== e.id))
    else if (e.type === 'session.deleted') this.#put(e.sessionId, [])
    // After a stop the user wants to have a say first.
    else if (e.type === 'answer.stopped' || e.type === 'answer.failed') this.#put(e.sessionId, words.map((w) => ({ ...w, held: true })))
    else if (e.type === 'answer.done' || e.type === 'plan.run') this.#soon(e.sessionId)
  }
  /** The chat has to be through with its answer first, and a plan may go on with its next task. */
  #soon(sessionId: string, tries = 0): void {
    setTimeout(() => {
      if (this.#closed || !this.next(sessionId).length || this.#sending.has(sessionId)) return
      if (this.#o.working(sessionId)) { this.#soon(sessionId, tries + 1); return }
      this.send(sessionId).catch((x: unknown) => { console.error('more:', message(x)); if (!this.#closed) this.#put(sessionId, this.get(sessionId).map((w) => ({ ...w, held: true }))) })
    }, this.#o.every ?? (tries < OFTEN ? 100 : 1_000)).unref()
  }
  #put(sessionId: string, words: MoreWords[]): void {
    if (words.length) this.#all[sessionId] = words; else delete this.#all[sessionId]
    this.#o.write(this.#all); this.#o.onChange(sessionId, words)
  }
}
