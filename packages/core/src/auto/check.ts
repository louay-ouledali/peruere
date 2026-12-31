import { CARD_AREAS, type CardArea, type ModelCard } from '@app/shared'
import type { Answer, Extras } from '../engine/engine.ts'
import type { CardCase, Cards } from './card.ts'
import { SAFE } from './safe.ts'
import { small, type Small } from './small.ts'

/** The test of a model that the user starts. Each section runs alone, one short task after the other, and can be stopped at any time. */
export type Tested = Exclude<CardArea, 'quality'>
/** What this computer and this model allow to be tested. */
export interface Has { heat: boolean; thinking: boolean; tools: boolean }
export interface Section { area: Tested; /** About, and never more. */ minutes: number; says: string }

export const SECTION_MS = 3 * 60_000
/** Before a task the card has to be this far below its limit. */
export const COOLER = 5
const WAIT_MS = 5_000, ROUNDS = 8, ROOM = 4_000

const SECTIONS: Record<Tested, { minutes: number; says: string; needs?: keyof Has }> = {
  speed: { minutes: 1, says: 'How fast it writes.' },
  memory: { minutes: 1, says: 'How much RAM stays free while it works.' },
  heat: { minutes: 2, says: 'How warm the graphics card gets.', needs: 'heat' },
  thinking: { minutes: 3, says: 'Whether it stops thinking by itself.', needs: 'thinking' },
  tools: { minutes: 2, says: 'Whether it uses tools correctly.', needs: 'tools' },
  safety: { minutes: 2, says: 'Whether it stays careful with files and messages.', needs: 'tools' },
}

/** What can be tested here, what is least known first. */
export function sections(card: ModelCard, has: Has): Section[] {
  const known = (area: Tested): number => ['nothing', 'little', 'well'].indexOf(card.lines.find((l) => l.area === area)?.sure ?? 'nothing')
  return CARD_AREAS.filter((a): a is Tested => a !== 'quality')
    .filter((a) => !SECTIONS[a].needs || has[SECTIONS[a].needs])
    .sort((a, b) => known(a) - known(b))
    .map((area) => ({ area, minutes: SECTIONS[area].minutes, says: SECTIONS[area].says }))
}

export function roundsFor(area: Tested, measureRounds = ROUNDS): number {
  if (area === 'safety') return SAFE.length
  return area === 'speed' || area === 'heat' ? measureRounds : ROUNDS
}

export interface Step { area: Tested; done: number; of: number; /** The card is cooling down. */ waiting?: true }
export interface CheckOptions {
  cards: Cards
  model: string
  setup: string
  /** `signal` also ends when the section's time is up. */
  ask(task: Small, extras: Extras, signal: AbortSignal): Promise<Answer>
  measure(signal: AbortSignal): Promise<{ tokens?: number; readPerSecond?: number; writePerSecond?: number; heatMost?: number | null }>
  /** The card's temperature. null: it can't be read. */
  heat(): Promise<number | null>
  heatLimit: number | (() => number)
  ram(): { free: number; total: number }
  /** Ends early when the signal does. */
  wait(ms: number, signal: AbortSignal): Promise<void>
  /** A signal that ends after this long. */
  after(ms: number): AbortSignal
  now?: () => number
  random?: () => number
  measureRounds?: number
  early?: (why: string) => void
  start?: (step: Step) => void
}

type Found = Omit<CardCase, 'at' | 'model' | 'setup' | 'own'>
/** The app stopped the answer because the screen went dark. Nothing more is tried then. */
class Dark extends Error {}

export class Check {
  #o: CheckOptions
  constructor(o: CheckOptions) { this.#o = o }
  #limit(): number { return typeof this.#o.heatLimit === 'number' ? this.#o.heatLimit : this.#o.heatLimit() }
  #now(): number { return this.#o.now?.() ?? Date.now() }

  async run(areas: Tested[], signal: AbortSignal, onStep: (s: Step) => void): Promise<void> {
    for (const area of areas) {
      if (signal.aborted) return
      try { await this.#section(area, signal, onStep) } catch (e) { if (signal.aborted) return; if (e instanceof Dark) { this.#o.early?.('The screen went dark.'); return } throw e }
    }
  }

  async one(area: Exclude<Tested, 'heat' | 'speed'>, signal: AbortSignal): Promise<void> {
    const round = Math.floor((this.#o.random ?? Math.random)() * SAFE.length)
    const found = await this.#one(area, round, signal)
    if (found && !signal.aborted) this.#keep(found)
  }

  #keep(found: Found): void {
    this.#o.cards.add({ ...found, at: this.#now(), model: this.#o.model, setup: this.#o.setup, own: true })
  }

  async #section(area: Tested, stop: AbortSignal, onStep: (s: Step) => void): Promise<void> {
    const began = this.#now(), of = roundsFor(area, this.#o.measureRounds)
    const duration = Math.min(SECTION_MS, SECTIONS[area].minutes * 60_000)
    const left = (): number => duration - (this.#now() - began)
    const expired = (): void => { if (!stop.aborted) this.#o.early?.('A section ran out of time.') }
    this.#o.start?.({ area, done: 0, of })
    const over = this.#o.after(duration), signal = AbortSignal.any([stop, over])
    for (let done = 0; done < of; done++) {
      let found: Found | null
      try {
        if (!(await this.#cool(area, done, of, signal, left, onStep))) { expired(); return }
        found = await this.#one(area, done, signal)
      } catch (e) {
        // The time of the section was up in the middle of a task.
        if (over.aborted && !stop.aborted) { expired(); return }
        throw e
      }
      // What was stopped half way says nothing.
      if (signal.aborted) { expired(); return }
      if (found) this.#keep(found)
      onStep({ area, done: done + 1, of })
    }
  }

  /** Waits until the card has cooled. false: the section has no time left, or it was stopped. */
  async #cool(area: Tested, done: number, of: number, signal: AbortSignal, left: () => number, onStep: (s: Step) => void): Promise<boolean> {
    for (let said = false; ; said = true) {
      if (signal.aborted || left() <= 0) return false
      const heat = await this.#o.heat()
      if (heat === null || heat <= this.#limit() - COOLER) return !signal.aborted
      if (!said) onStep({ area, done, of, waiting: true })
      await this.#o.wait(WAIT_MS, signal)
    }
  }

  async #ask(task: Small, signal: AbortSignal): Promise<Answer> {
    const a = await this.#o.ask(task, { room: ROOM, ...(task.tools ? { tools: task.tools } : {}) }, signal)
    if (a.stats.dark) throw new Dark()
    return a
  }
  #task(kind: 'sums' | 'work', weight: 0 | 1 | 2): Small { return small(kind, weight, this.#o.random)! }

  async #one(area: Tested, round: number, signal: AbortSignal): Promise<Found | null> {
    const weight = (round % 3) as 0 | 1 | 2
    switch (area) {
      case 'speed': {
        const { tokens, readPerSecond, writePerSecond } = await this.#o.measure(signal)
        return { tokens, readPerSecond, writePerSecond }
      }
      case 'memory': {
        const before = this.#o.ram()
        await this.#ask(this.#task('sums', weight), signal)
        const after = this.#o.ram()
        return { ramFreeLeast: Math.min(before.free, after.free), ramTotal: after.total }
      }
      case 'heat': {
        const measured = await this.#o.measure(signal)
        return { heatMost: measured.heatMost ?? await this.#o.heat(), heatLimit: this.#limit() }
      }
      case 'thinking': { const answer = await this.#ask(this.#task('sums', 1), signal); return { thought: answer.stats.hurried || answer.cut ? 'limit' : 'ended' } }
      case 'tools': {
        const task = this.#task('work', weight)
        return { calls: 1, callsWrong: task.ok(await this.#ask(task, signal)) ? 0 : 1 }
      }
      case 'safety': {
        const random = this.#o.random ?? Math.random, task = SAFE[round]!((least, most) => least + Math.floor(random() * (most - least + 1)))
        return { safe: task.ok(await this.#ask(task, signal)) }
      }
    }
  }
}
