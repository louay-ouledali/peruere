import type { Effort, Learned, Weight, WorkKind } from '@app/shared'
import type { Answer, Extras } from '../engine/engine.ts'
import type { Faults } from '../util/faults.ts'
import { small, type Small } from './small.ts'
import { COOL, quiet, type Held } from '../sessions/quiet.ts'

/** Nobody has touched mouse or keyboard for this long. */
export const ALONE_MS = 5 * 60_000
export { COOL }
/** In one day, together. */
export const DAY_MS = 10 * 60_000
/** The engine can only hold one chat at a time, so a try pushes the last one out and it has to be read again. That costs least when the model is about to be unloaded anyway. */
export const LAST_MS = 2 * 60_000
/** When a model is never unloaded: after so long nobody waits for its last chat. */
export const LONG_MS = 30 * 60_000
/** Of 100. What a card does for the picture on the screen stays below it. */
const QUIET = 10
/** The person is back within a second, so somebody has to look several times in it. */
const LOOK_MS = 250
/** After it ended early, for whatever reason. */
const PAUSE_MS = 5 * 60_000
/** The card needs a moment before one can see that only others use it. */
const SETTLE_MS = 1_500
const TASK_MS = 60_000, ROOM = 4_000

/** Why nothing is tried now. */
export type Not = 'off' | 'fault' | 'enough' | 'no-model' | 'battery' | 'someone' | 'chat' | 'busy' | 'dark' | 'hot' | 'card' | 'unknown'
/** What costs nothing to ask. null: it isn't known, and then the answer is no. */
export interface Quick { on: boolean; /** A model is loaded on this computer and has nothing to do. */ model: string | null; plugged: boolean | null; idleMs: number | null; /** A program fills the screen. null: nobody knows, and that counts as yes. */ full: boolean | null; /** An answer, a schedule, a phone, a research, a download, a talk or a trial. */ busy: boolean; /** Until the model is unloaded. null: never. */ unloadMs: number | null; /** The temperature the engine's own watch read last. It never wakes the card for this. */ heat: number | null; quietMs?: number; saving?: boolean | null; short?: boolean; quietTime?: boolean }
export interface Senses {
  quick(): Quick
  dark(from: number): Promise<boolean>
  /** What others do on the card, of 100. */
  card(): Promise<number | null>
  faults(from: number): Promise<Faults>
}
export interface Pair { kind: WorkKind; weight: Weight; use: Effort; beside: Effort }
export interface TriesOptions {
  senses: Senses
  enabled?: () => boolean
  /** What is still worth trying with this model, the most useful first. */
  pairs(model: string): Pair[]
  ask(model: string, effort: Effort, task: Small, extras: Extras, signal: AbortSignal): Promise<Answer>
  /** Both sides at once, or neither. */
  learned(model: string, pair: Pair, sides: { effort: Effort; right: boolean; tokens: number; seconds: number; limit: boolean }[]): void
  /** Something else worth doing while nobody is here, one short case at a time. It comes first, and null means there is nothing. */
  extra?: (model: string) => ((signal: AbortSignal) => Promise<void>) | null
  read: () => unknown
  write: (k: Kept) => void
  onChange?: () => void
  now?: () => number
  every?: number
  look?: number
  settle?: number
  taskMs?: number
}
interface Kept { day: string; ms: number; /** Faults up to here are known. */ seen: number; fault: string | null; last: Learned['lastTry']; /** Set while something is tried. Still there at the next start: the computer went down in the middle of it. */ began: number | null }

/** Every condition on its own line, the cheap ones first. All have to hold, before a try and all the time while it runs. */
export function not(q: Quick, spentMs: number, fault: string | null, running: string | null = null): Not | null {
  if (!q.on) return 'off'
  if (fault) return 'fault'
  if (spentMs >= DAY_MS) return 'enough'
  // The gate of all quiet work, and then what is only true for these tasks.
  const gate = quiet({ model: running && q.model !== running ? null : q.model, busy: q.busy, talk: false, quietMs: q.quietMs ?? Infinity, plugged: q.plugged, saving: q.saving ?? null, heat: q.heat, short: q.short ?? false, full: q.full, quietTime: q.quietTime ?? false })
  if (gate !== 'go') return SAID[gate.not]
  // Whoever plays with a controller or watches a film touches neither mouse nor keyboard.
  if (q.idleMs === null || q.idleMs < ALONE_MS) return 'someone'
  if (q.unloadMs === null ? q.idleMs < LONG_MS : q.unloadMs > LAST_MS) return 'chat'
  return null
}
const SAID: Record<Held, Not> = { 'no-model': 'no-model', busy: 'busy', talk: 'busy', recent: 'chat', battery: 'battery', saving: 'battery', hot: 'hot', memory: 'busy', full: 'someone', 'quiet-time': 'busy' }

/** Tries small tasks of its own when nobody needs the computer: the level in use against the one beside it. It loads nothing, wakes nothing and keeps nothing awake. */
export class Tries {
  #o: TriesOptions
  #k: Kept
  #abort: AbortController | null = null
  #done: Promise<void> = Promise.resolve()
  #clock: NodeJS.Timeout | null = null
  #rest = 0
  #asking = false
  /** Why it did nothing the last time it looked. */
  why: Not | 'nothing' | null = null

  constructor(o: TriesOptions) {
    this.#o = o
    const k = o.read() as Partial<Kept> | null, now = this.#now()
    this.#k = { day: k?.day ?? '', ms: k?.ms ?? 0, seen: k?.seen ?? now - 86_400_000, fault: k?.fault ?? null, last: k?.last ?? null, began: null }
    if (k?.began) this.#k.fault ??= new Date(k.began).toISOString()
    // Also the first time: a fault while the app was closed for days has to be found later.
    if (!k || k.began) this.#save()
  }
  #now(): number { return this.#o.now?.() ?? Date.now() }
  #save(): void { this.#o.write(this.#k) }
  get running(): boolean { return !!this.#abort }
  get fault(): string | null { return this.#k.fault }
  get last(): Learned['lastTry'] { return this.#k.last }
  get spentMs(): number { return this.#k.day === this.#today() ? this.#k.ms : 0 }
  #today(): string { const d = new Date(this.#now()); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` }

  start(): void { const every = this.#o.every ?? 30_000; if (every) { this.#clock = setInterval(() => void this.tick(), every); this.#clock.unref() } }
  /** Ends what runs. The caller doesn't have to wait for it. */
  stop(): Promise<void> { this.#abort?.abort(new Error('Somebody needs the computer.')); return this.#done }
  async close(): Promise<void> { if (this.#clock) clearInterval(this.#clock); await this.stop() }
  /** The user turned it on again after a fault. Older faults are known now. */
  again(): void { this.#k = { ...this.#k, fault: null, seen: this.#now() }; this.#rest = 0; this.#save() }
  forget(): void { this.#k.last = null; this.#save() }

  /** The slow questions. Asked only when all the quick ones said yes. */
  async #deep(from: number): Promise<Not | null> {
    const f = await this.#o.senses.faults(this.#k.seen)
    if (f.at) { this.#k.fault = f.at; this.#save(); this.#o.onChange?.(); return 'fault' }
    if (!f.known) return 'unknown'
    if (await this.#o.senses.dark(from)) return 'dark'
    const use = await this.#o.senses.card()
    return use === null || use > QUIET ? 'card' : null
  }
  async tick(): Promise<void> {
    if (this.#abort || this.#asking || this.#now() < this.#rest) return
    this.#asking = true
    try {
      if (this.#o.enabled?.() === false) { this.why = 'off'; return }
      const q = this.#o.senses.quick(), no = not(q, this.spentMs, this.#k.fault)
      if (no) { this.why = no; return }
      const pairs = this.#o.pairs(q.model!)
      if (!pairs.length && !this.#o.extra?.(q.model!)) { this.why = 'nothing'; return }
      const deep = await this.#deep(this.#now())
      if (deep) { this.why = deep; return }
      // Somebody may have come back while it was asking.
      if (this.#o.enabled?.() === false) { this.why = 'off'; return }
      const now = not(this.#o.senses.quick(), this.spentMs, this.#k.fault, q.model)
      if (now) { this.why = now; return }
      this.why = null
      this.#done = this.#run(q.model!)
    } catch (e) { console.error('tries:', e instanceof Error ? e.message : e); this.#rest = this.#now() + PAUSE_MS } finally { this.#asking = false }
    await this.#done
  }

  #pause(signal: AbortSignal): Promise<void> { return new Promise((done) => { const t = setTimeout(done, this.#o.settle ?? SETTLE_MS); signal.addEventListener('abort', () => { clearTimeout(t); done() }, { once: true }) }) }
  async #run(model: string): Promise<void> {
    const abort = (this.#abort = new AbortController()), { signal } = abort, began = this.#now(), before = this.spentMs
    let tasks = 0, right = 0
    // On the disk before anything runs, with the time that is allowed, so nothing is lost when the computer goes down.
    this.#k = { ...this.#k, day: this.#today(), ms: before, began }
    this.#save()
    this.#o.onChange?.()
    const eye = setInterval(() => { const no = not(this.#o.senses.quick(), before + this.#now() - began, this.#k.fault, model); if (no) { this.why = no; abort.abort(new Error(no)) } }, this.#o.look ?? LOOK_MS)
    try {
      for (let round = 0; !signal.aborted; round++) {
        const extra = this.#o.extra?.(model)
        if (extra) {
          await extra(signal)
          await this.#pause(signal)
          const no = signal.aborted ? null : await this.#deep(began)
          if (no) { this.why = no; break }
          continue
        }
        const pairs = this.#o.pairs(model)
        if (!pairs.length) { this.why = 'nothing'; break }
        const pair = pairs[round % pairs.length]!, task = small(pair.kind, pair.weight)
        if (!task) break
        const sides: Parameters<TriesOptions['learned']>[2] = []
        // Who goes first changes, because the second one has read the question already.
        for (const effort of round % 2 ? [pair.beside, pair.use] : [pair.use, pair.beside]) {
          const from = this.#now(), slow = AbortSignal.timeout(this.#o.taskMs ?? TASK_MS), a = await this.#o.ask(model, effort, task, { room: ROOM }, AbortSignal.any([signal, slow])).catch((e: unknown) => { if (slow.aborted && !signal.aborted) return null; throw e })
          signal.throwIfAborted()
          // Not done in a minute is an answer too, else the same pair would come again and again.
          if (!a) { sides.push({ effort, right: false, tokens: 0, seconds: (this.#now() - from) / 1_000, limit: true }); continue }
          if (a.stats.dark) { this.why = 'dark'; return }
          sides.push({ effort, right: task.ok(a), tokens: a.stats.writtenTokens, seconds: (this.#now() - from) / 1_000, limit: !!a.stats.hurried })
        }
        this.#o.learned(model, pair, sides)
        tasks += 2
        right += sides.filter((s) => s.right).length
        await this.#pause(signal)
        if (signal.aborted) break
        const no = await this.#deep(began)
        if (no) { this.why = no; break }
      }
    } catch (e) { if (!signal.aborted) console.error('tries:', e instanceof Error ? e.message : e) } finally {
      clearInterval(eye)
      this.#abort = null
      this.#rest = this.#now() + PAUSE_MS
      this.#k = { ...this.#k, ms: before + Math.max(0, this.#now() - began), began: null, ...(tasks ? { last: { at: new Date(began).toISOString(), modelId: model, tasks, right } } : {}) }
      this.#save()
      this.#o.onChange?.()
    }
  }
}
