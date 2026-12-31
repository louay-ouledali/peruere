import { EFFORTS, type Effort, type Learned, type LearnedStep, type Sign, type Weight, type WorkKind } from '@app/shared'
import type { Result } from './table.ts'

/** One answer, or one small task of the app's own. Numbers and kinds only: no words, no names, no session. */
export interface Case {
  at: number
  kind: WorkKind
  weight: Weight
  model: string
  effort: Effort
  tokens: number
  seconds: number
  /** The app ended the thinking. */
  limit?: true
  sign?: Sign
  /** One of the app's own small tasks, checked by code. */
  own?: true
}
/** A level that came from experience. */
interface Level { effort: Effort; /** Only what came after it says something about it. */ since: number; from?: Effort; /** How good the level before was, 0 to 1. Gone when the watching is over. */ before?: number; /** Not tried again until then. */ rest?: { effort: Effort; until: number } }
interface Kept { cases: Case[]; levels: Record<string, Level>; steps: LearnedStep[] }

/** So many cases before anything changes, and again before a change is kept. */
const ENOUGH_CASES = 8
/** Every case counts half as much after a month, so an old habit of a model that got better doesn't stay for ever. */
const HALF_MS = 30 * 86_400_000
const MOST_CASES = 800, MOST_STEPS = 40
/** Of 1. Below the first a level is too weak, and only from the second on it is worth asking whether less would do. */
const WEAK = 0.75, STRONG = 0.9
/** This much worse than before is worse. */
const WORSE = 0.1
/** Nobody complained: that is a good sign, but no proof. */
const SILENT = 0.92
/** An answer that was stopped may have been good. */
const WORTH: Record<Sign, number> = { handed: 0, more: 0, again: 0.25, wrong: 0, back: 0.5, stopped: 0.5, limit: 0 }

const at = (e: Effort): number => EFFORTS.indexOf(e)
const keyFor = (model: string, kind: WorkKind, weight: Weight): string => `${model} ${kind} ${weight}`
const good = (c: Case): number => (c.sign ? WORTH[c.sign] : c.own ? 1 : SILENT)

interface LearnerOptions { read: () => unknown; write: (k: Kept) => void; now?: () => number }

/** Learns from what happens which level of thinking suits which model and kind of work. It moves one level at a time, watches, and takes a change back when things get worse. */
export class Learner {
  #o: LearnerOptions
  #k: Kept
  constructor(o: LearnerOptions) { this.#o = o; const k = o.read() as Partial<Kept> | null; this.#k = { cases: k?.cases ?? [], levels: k?.levels ?? {}, steps: k?.steps ?? [] } }
  #now(): number { return this.#o.now?.() ?? Date.now() }
  #save(): void { this.#o.write(this.#k) }
  #weigh(c: Case): number { return 0.5 ** (Math.max(0, this.#now() - c.at) / HALF_MS) }
  /** How good these were, and how much they count. */
  #rate(all: Case[]): { n: number; rate: number } { const n = all.reduce((a, c) => a + this.#weigh(c), 0); return { n, rate: n ? all.reduce((a, c) => a + this.#weigh(c) * good(c), 0) / n : 0 } }
  static #enough(n: number): boolean { return n >= ENOUGH_CASES - 0.5 }

  /** `levels`: what this model can do, without the longest. Gives back the case, so a complaint that comes later can still be put on it. */
  add(c: Case, levels: Effort[]): Case {
    // It had to be handed over, so it was harder than it was graded. For this model it says something about the heavier work.
    const kept: Case = c.sign === 'handed' && c.weight < 2 ? { ...c, weight: (c.weight + 1) as Weight } : c
    this.#k.cases.push(kept)
    if (this.#k.cases.length > MOST_CASES) this.#k.cases.splice(0, this.#k.cases.length - MOST_CASES)
    this.#review(kept, levels)
    this.#save()
    return kept
  }
  /** The user was not happy after all. */
  mark(c: Case, sign: Sign, levels: Effort[]): void {
    if (c.sign || !this.#k.cases.includes(c)) return
    c.sign = sign
    this.#review(c, levels)
    this.#save()
  }

  #review(c: Case, levels: Effort[]): void {
    const now = this.#now(), key = keyFor(c.model, c.kind, c.weight), all = this.#k.cases.filter((x) => x.model === c.model && x.kind === c.kind && x.weight === c.weight)
    const level = this.#k.levels[key], use = level?.effort ?? all.findLast((x) => !x.own)?.effort
    // What was only tried says nothing about which level is in use.
    if (use === undefined || !levels.includes(use)) return
    const here = all.filter((x) => x.effort === use && x.at > (level?.since ?? 0)), { n, rate } = this.#rate(here)
    if (!Learner.#enough(n)) return
    if (level?.before !== undefined && level.from) {
      const step = this.#k.steps.find((s) => s.state === 'watching' && keyFor(s.modelId, s.kind, s.weight) === key)
      if (rate < level.before - WORSE) {
        this.#k.levels[key] = { effort: level.from, since: now, rest: { effort: use, until: now + HALF_MS } }
        if (step) step.state = 'back'
        return
      }
      delete level.before
      delete level.from
      if (step) step.state = 'kept'
    }
    const list = levels.filter((e): boolean => e !== 'max').sort((a, b) => at(a) - at(b)), i = list.indexOf(use), rests = (e: Effort | undefined): boolean => !!e && level?.rest?.effort === e && level.rest.until > now
    const up = list[i + 1], down = i > 0 ? list[i - 1] : undefined
    if (rate < WEAK) { if (up && !rests(up)) this.#move(key, c, use, up, rate); return }
    // Tools need some thinking with these models, so for work in a folder it never goes below the short one.
    if (!down || rests(down) || rate < STRONG || (down === 'off' && c.kind === 'work')) return
    // Less thinking has to prove itself first, with the app's own tasks. Silence of the user is not enough for that.
    const less = this.#rate(all.filter((x) => x.own && x.effort === down)), same = this.#rate(all.filter((x) => x.own && x.effort === use))
    if (Learner.#enough(less.n) && less.rate >= STRONG && (!same.n || less.rate >= same.rate - 0.05)) this.#move(key, c, use, down, rate)
  }
  #move(key: string, c: Case, from: Effort, to: Effort, before: number): void {
    const now = this.#now(), rest = this.#k.levels[key]?.rest
    this.#k.levels[key] = { effort: to, from, before, since: now, ...(rest ? { rest } : {}) }
    this.#k.steps = [{ at: new Date(now).toISOString(), modelId: c.model, kind: c.kind, weight: c.weight, from, to, state: 'watching' as const }, ...this.#k.steps].slice(0, MOST_STEPS)
  }

  /** What Auto uses: levels that were learned, how often a model solved something, and which kinds are harder than they look. */
  level(model: string, kind: WorkKind, weight: Weight): Effort | undefined { return this.#k.levels[keyFor(model, kind, weight)]?.effort }
  results(): Result[] {
    const by = Map.groupBy(this.#k.cases, (c) => `${keyFor(c.model, c.kind, c.weight)} ${c.effort}`)
    return [...by.values()].flatMap((all) => {
      const { n, rate } = this.#rate(all), c = all[0]!
      return Learner.#enough(n) ? [{ model: c.model, kind: c.kind, step: c.weight, effort: c.effort, solved: rate * 100, cases: n, tokens: all.reduce((a, x) => a + x.tokens, 0) / all.length }] : []
    })
  }
  /** Tasks graded as easy that had to be handed over were graded wrong. This much is added for the kind. */
  lift(kind: WorkKind): number {
    // They were filed one step heavier, so the lighter ones that went well are what they are compared with.
    const real = this.#k.cases.filter((c) => c.kind === kind && !c.own), handed = this.#rate(real.filter((c) => c.sign === 'handed')).n, all = handed + this.#rate(real.filter((c) => c.sign !== 'handed' && c.weight < 2)).n
    return Learner.#enough(all) ? Math.round(Math.min(0.15, Math.max(0, handed / all - 0.1) * 0.5) * 100) / 100 : 0
  }
  /** The work this model does most, for the small tasks. */
  usual(model: string): { kind: WorkKind; weight: Weight; effort: Effort }[] {
    const by = Map.groupBy(this.#k.cases.filter((c) => c.model === model && !c.own), (c) => keyFor(model, c.kind, c.weight))
    return [...by.values()].sort((a, b) => b.length - a.length).map((all) => { const c = all.at(-1)!; return { kind: c.kind, weight: c.weight, effort: this.level(model, c.kind, c.weight) ?? c.effort } })
  }

  /** What is still open for the small tasks: the level in use against the one below it. */
  open(model: string, levels: Effort[], can: (k: WorkKind) => boolean): { kind: WorkKind; weight: Weight; use: Effort; beside: Effort }[] {
    const list = levels.filter((e): boolean => e !== 'max').sort((a, b) => at(a) - at(b)), now = this.#now()
    return this.usual(model).flatMap(({ kind, weight, effort: use }) => {
      const beside = list[list.indexOf(use) - 1], level = this.#k.levels[keyFor(model, kind, weight)]
      if (!can(kind) || !beside || (beside === 'off' && kind === 'work') || level?.before !== undefined || (level?.rest?.effort === beside && level.rest.until > now)) return []
      // Enough is known about it for now.
      const own = this.#rate(this.#k.cases.filter((c) => c.own && c.model === model && c.kind === kind && c.weight === weight && c.effort === beside))
      return Learner.#enough(own.n) ? [] : [{ kind, weight, use, beside }]
    })
  }

  view(): Pick<Learned, 'answers' | 'tries' | 'steps' | 'harder'> {
    const { cases, steps } = this.#k, own = cases.filter((c) => c.own).length
    return structuredClone({ answers: cases.length - own, tries: own, steps, harder: [...new Set(cases.map((c) => c.kind))].filter((k) => this.lift(k) > 0) })
  }
  forget(): void { this.#k = { cases: [], levels: {}, steps: [] }; this.#save() }
  /** The model was removed. */
  drop(model: string): void {
    this.#k = { cases: this.#k.cases.filter((c) => c.model !== model), steps: this.#k.steps.filter((s) => s.modelId !== model), levels: Object.fromEntries(Object.entries(this.#k.levels).filter(([k]) => !k.startsWith(`${model} `))) }
    this.#save()
  }
}
