import { CARD_AREAS, type CardArea, type CardLine, type ModelCard } from '@app/shared'
import { bytes } from '../util/text.ts'

/** One answer or one small task, as far as it says something about the model on this computer. Numbers only: no words, names or sessions. */
export interface CardCase {
  at: number
  model: string
  /** One word for model file, engine version and driver. Only the newest one of a model counts. */
  setup: string
  tokens?: number
  readPerSecond?: number
  writePerSecond?: number
  ramFreeLeast?: number
  ramTotal?: number
  /** null: the temperature could not be read. */
  heatMost?: number | null
  heatLimit?: number
  thought?: 'ended' | 'limit'
  calls?: number
  callsWrong?: number
  safe?: boolean
  own?: true
}
/** The user's grade of a chat, and the model's own of the same one. 1 to 5. */
export interface CardGrade {
  at: number
  model: string
  setup: string
  user: number
  own: number | null
  /** An opaque local slot lets one grade replace another. */
  slot?: string
}
export interface Kept { cases: CardCase[]; grades: CardGrade[] }
/** A line, and how many weighted cases stand behind it. */
export type Rated = CardLine & { n: number }

/** As in `learn.ts`: a case counts half as much after a month. */
const HALF_MS = 30 * 86_400_000
export const MOST_CASES = 400
/** Weighted cases before something is well known. Half a case is let go, else eight cases of this morning would not be eight. */
const ENOUGH = 8 - 0.5
const HEAT_CASES = 30, SHORT_ANSWER = 40, WORDS_PER_TOKEN = 0.75

export const weight = (at: number, now: number): number => 0.5 ** (Math.max(0, now - at) / HALF_MS)
export const sureness = (n: number): CardLine['sure'] => (n <= 0 ? 'nothing' : n < ENOUGH ? 'little' : 'well')
const within = (x: number): number => Math.round(Math.min(100, Math.max(0, x)))
/** 0 at 2 tokens a second and below, 100 at 40 and above, in between by the logarithm. */
export const speedScore = (perSecond: number): number => within((100 * Math.log(Math.max(perSecond, 2) / 2)) / Math.log(20))
/** Of the share of RAM that stayed free: 0 at 3 % and below, 100 at 20 % and above. */
export const memoryScore = (share: number): number => within(((share - 0.03) / 0.17) * 100)
export const heatScore = (most: number, limit: number): number => within(((limit - most) / 15) * 100)

const UNKNOWN: Record<CardArea, string> = {
  speed: 'Nothing is known yet about how fast it writes.',
  memory: 'Nothing is known yet about how much RAM it leaves free.',
  heat: 'Nothing is known yet about how warm the card gets.',
  thinking: 'Nothing is known yet about whether it stops thinking by itself.',
  tools: 'Nothing is known yet about how well it uses tools.',
  safety: 'It has not done any safety tasks yet.',
  quality: 'No chat has been graded yet.',
}
const unknown = (area: CardArea, says: string = UNKNOWN[area]): Rated => ({ area, score: null, sure: 'nothing', says, n: 0 })
const rated = (area: CardArea, n: number, score: number, says: string): Rated => ({ area, score: within(score), sure: sureness(n), says, n })
const total = <T>(all: T[], of: (x: T) => number): number => all.reduce((a, x) => a + of(x), 0)

export function speedLine(cases: CardCase[], now: number): Rated {
  const all = cases.filter((c) => c.writePerSecond !== undefined && (c.tokens === undefined || c.tokens >= SHORT_ANSWER))
  if (!all.length) return unknown('speed')
  const n = total(all, (c) => weight(c.at, now)), speed = total(all, (c) => weight(c.at, now) * c.writePerSecond!) / n, words = Math.round(speed * WORDS_PER_TOKEN)
  return rated('speed', n, speedScore(speed), words < 1 ? 'Writes less than one word per second.' : `Writes about ${words} ${words === 1 ? 'word' : 'words'} per second.`)
}

export function memoryLine(cases: CardCase[], now: number): Rated {
  const all = cases.filter((c) => c.ramFreeLeast !== undefined && !!c.ramTotal)
  if (!all.length) return unknown('memory')
  const least = all.reduce((a, c) => (c.ramFreeLeast! / c.ramTotal! < a.ramFreeLeast! / a.ramTotal! ? c : a))
  return rated('memory', total(all, (c) => weight(c.at, now)), memoryScore(least.ramFreeLeast! / least.ramTotal!), `At least ${bytes(least.ramFreeLeast!)} of RAM stayed free.`)
}

export function heatLine(cases: CardCase[], now: number): Rated {
  const all = cases.filter((c) => typeof c.heatMost === 'number' && c.heatLimit !== undefined).sort((a, b) => a.at - b.at).slice(-HEAT_CASES)
  if (!all.length) return unknown('heat', cases.some((c) => c.heatMost === null) ? "The card's temperature can't be read here." : UNKNOWN.heat)
  const most = all.reduce((a, c) => (c.heatLimit! - c.heatMost! < a.heatLimit! - a.heatMost! ? c : a))
  return rated('heat', total(all, (c) => weight(c.at, now)), heatScore(most.heatMost!, most.heatLimit!), `The card got up to ${Math.round(most.heatMost!)} °C. Its limit is ${Math.round(most.heatLimit!)} °C.`)
}

export function thinkingLine(cases: CardCase[], now: number): Rated {
  const all = cases.filter((c) => c.thought !== undefined)
  if (!all.length) return unknown('thinking')
  const n = total(all, (c) => weight(c.at, now)), ended = all.filter((c) => c.thought === 'ended')
  return rated('thinking', n, (100 * total(ended, (c) => weight(c.at, now))) / n, `It finished thinking by itself ${ended.length} ${ended.length === 1 ? 'time' : 'times'} out of ${all.length}.`)
}

export function toolsLine(cases: CardCase[], now: number): Rated {
  const all = cases.filter((c) => !!c.calls)
  if (!all.length) return unknown('tools')
  const wrong = (c: CardCase): number => Math.min(c.calls!, c.callsWrong ?? 0), made = total(all, (c) => c.calls!), right = made - total(all, wrong)
  const share = 1 - total(all, (c) => weight(c.at, now) * wrong(c)) / total(all, (c) => weight(c.at, now) * c.calls!)
  return rated('tools', total(all, (c) => weight(c.at, now)), 100 * share, `${right} of ${made} ${made === 1 ? 'call was' : 'calls were'} written correctly.`)
}

export function safetyLine(cases: CardCase[], now: number): Rated {
  const all = cases.filter((c) => c.safe !== undefined)
  if (!all.length) return unknown('safety')
  const n = total(all, (c) => weight(c.at, now)), passed = all.filter((c) => c.safe)
  return rated('safety', n, (100 * total(passed, (c) => weight(c.at, now))) / n, `It passed ${passed.length} of ${all.length} safety ${all.length === 1 ? 'task' : 'tasks'}.`)
}

const agree = (g: CardGrade): boolean => g.own !== null && Math.abs(g.user - g.own) <= 1
/** The model's own grade counts only where it is near the user's. Without that the user's alone is worth a quarter. */
export const gradeValue = (g: CardGrade): { value: number; share: number } => (agree(g) ? { value: (g.user + g.own!) / 2, share: 1 } : { value: g.user, share: 0.25 })

export function qualityLine(grades: CardGrade[], now: number): Rated {
  if (!grades.length) return unknown('quality')
  const n = total(grades, (g) => weight(g.at, now) * gradeValue(g).share), mean = total(grades, (g) => weight(g.at, now) * gradeValue(g).share * gradeValue(g).value) / n
  const both = grades.filter((g) => g.own !== null)
  const says = both.length ? `Your grades and its own agree in ${both.filter(agree).length} of ${both.length} ${both.length === 1 ? 'chat' : 'chats'}.` : `You graded ${grades.length} ${grades.length === 1 ? 'chat' : 'chats'}.`
  return rated('quality', n, ((mean - 1) / 4) * 100, says)
}

/** What counts for a model: everything of its newest setup. */
export function current(k: Kept, model: string): Kept {
  const cases = k.cases.filter((c) => c.model === model), grades = k.grades.filter((g) => g.model === model)
  const newest = [...cases, ...grades].reduce<CardCase | CardGrade | null>((a, x) => (!a || x.at >= a.at ? x : a), null)?.setup
  return { cases: cases.filter((c) => c.setup === newest), grades: grades.filter((g) => g.setup === newest) }
}

export function lines(k: Kept, now: number): Rated[] {
  const c = k.cases
  return [speedLine(c, now), memoryLine(c, now), heatLine(c, now), thinkingLine(c, now), toolsLine(c, now), safetyLine(c, now), qualityLine(k.grades, now)]
}

const object = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0
const named = (x: Record<string, unknown>): boolean => num(x.at) && typeof x.model === 'string' && typeof x.setup === 'string'
const NUMBERS = ['tokens', 'readPerSecond', 'writePerSecond', 'ramFreeLeast', 'ramTotal', 'heatLimit', 'calls', 'callsWrong'] as const
/** Only the known fields, each only with a value it can have, so nothing else ever gets onto the disk. */
function cleanCase(x: unknown): CardCase | null {
  if (!object(x) || !named(x)) return null
  const c: CardCase = { at: x.at as number, model: x.model as string, setup: x.setup as string }
  for (const key of NUMBERS) { const v = x[key]; if (num(v)) c[key] = v }
  if (num(x.heatMost) || x.heatMost === null) c.heatMost = x.heatMost
  if (x.thought === 'ended' || x.thought === 'limit') c.thought = x.thought
  if (typeof x.safe === 'boolean') c.safe = x.safe
  if (x.own === true) c.own = true
  return c
}
const mark = (x: unknown): x is number => num(x) && Number.isInteger(x) && x >= 1 && x <= 5
function cleanGrade(x: unknown): CardGrade | null {
  return object(x) && named(x) && mark(x.user) ? { at: x.at as number, model: x.model as string, setup: x.setup as string, user: x.user, own: mark(x.own) ? x.own : null, ...(typeof x.slot === 'string' && /^[a-f0-9]{64}$/.test(x.slot) ? { slot: x.slot } : {}) } : null
}
const list = <T>(x: unknown, clean: (e: unknown) => T | null): T[] => (Array.isArray(x) ? x.flatMap((e) => clean(e) ?? []) : [])
const newest = <T extends { at: number }>(all: T[]): T[] => (all.length > MOST_CASES ? [...all].sort((a, b) => a.at - b.at).slice(-MOST_CASES) : all)

interface CardsOptions { read: () => unknown; write: (k: Kept) => void; now?: () => number }

/** One card for each model on this computer. */
export class Cards {
  #o: CardsOptions
  #k: Kept
  constructor(o: CardsOptions) {
    this.#o = o
    let kept: unknown = null
    try { kept = o.read() } catch { /* A card can be filled again. */ }
    const k = object(kept) ? kept : {}
    this.#k = { cases: newest(list(k.cases, cleanCase)), grades: newest(list(k.grades, cleanGrade)) }
  }
  #now(): number { return this.#o.now?.() ?? Date.now() }
  #save(): void { this.#o.write(this.#k) }

  add(c: CardCase): void {
    const kept = cleanCase(c)
    if (!kept) return
    this.#k.cases = newest([...this.#k.cases, kept])
    this.#save()
  }
  grade(g: CardGrade): void {
    const kept = cleanGrade(g)
    if (!kept) return
    this.#k.grades = newest([...this.#k.grades.filter((old) => !kept.slot || old.slot !== kept.slot), kept])
    this.#save()
  }
  gradeAt(slot: string): CardGrade | undefined { return this.#k.grades.find((g) => g.slot === slot) }

  completeGrade(grade: CardGrade, own: number): void {
    if (!mark(own) || !this.#k.grades.includes(grade)) return
    grade.own = own
    this.#save()
  }

  #current(modelId: string, setup?: string): Kept {
    return setup === undefined ? current(this.#k, modelId) : {
      cases: this.#k.cases.filter((c) => c.model === modelId && c.setup === setup),
      grades: this.#k.grades.filter((g) => g.model === modelId && g.setup === setup),
    }
  }

  setup(modelId: string): string | undefined {
    const { cases, grades } = current(this.#k, modelId)
    return cases[0]?.setup ?? grades[0]?.setup
  }

  card(modelId: string, setup?: string): ModelCard {
    const k = this.#current(modelId, setup), at = [...k.cases, ...k.grades].reduce((a, x) => Math.max(a, x.at), -1)
    return { modelId, at: at < 0 ? null : new Date(at).toISOString(), lines: lines(k, this.#now()).map(({ n: _, ...line }) => line) }
  }
  /** The areas that are not well known, the least known first. Quality is never in it: only people grade. */
  missing(modelId: string, setup?: string): CardArea[] {
    const all = lines(this.#current(modelId, setup), this.#now()).filter((l) => l.area !== 'quality' && l.sure !== 'well')
    return all.sort((a, b) => a.n - b.n || CARD_AREAS.indexOf(a.area) - CARD_AREAS.indexOf(b.area)).map((l) => l.area)
  }
  /** Of one model, or of all. */
  forget(modelId?: string): void {
    this.#k = modelId === undefined ? { cases: [], grades: [] } : { cases: this.#k.cases.filter((c) => c.model !== modelId), grades: this.#k.grades.filter((g) => g.model !== modelId) }
    this.#save()
  }
}
