import type { Effort, Weight, WorkKind } from '@app/shared'

/**
 * How often a model solved a kind of work at one level of thinking. `cases` says how much it weighs. What this computer counted itself is counted. In `START` many are guesses.
 * `model` is the id of the catalogue, or that of a connected model.
 */
export interface Result { model: string; kind: WorkKind | 'any'; step: Weight; effort: Effort; /** Of 100. */ solved: number; cases: number; /** Tokens written, thinking included. */ tokens: number }

/**
 * PARTLY GUESSES. They only help to choose, and are never shown to the user as something measured.
 * The values it begins with, until this computer has measured its own. From three places: the light test of 27 December 2026 with the app's own tools (one try per
 * task, so few cases), the contest of the hard tasks (Muse and Qwen4), and for the rest the independent scores in the notes of that day, weighed as guesses.
 */
export const START: Result[] = [
  ...rows('gemma-4-12b', { off: [[92, 7, 160], [62, 4, 650], [15, 2, 1_200]], short: [[96, 4, 300], [87, 4, 1_100], [38, 2, 1_900]], high: [[96, 2, 1_500], [88, 2, 2_600], [48, 2, 5_000]] }),
  ...rows('qwen3.5-9b', { off: [[92, 7, 180], [78, 4, 900], [28, 2, 1_700]], short: [[95, 3, 700], [86, 4, 1_800], [36, 2, 3_500]], high: [[95, 2, 2_500], [87, 2, 5_000], [45, 2, 9_000]] }),
  ...rows('ornith-1.5-9b', { off: [[92, 7, 200], [80, 4, 900], [32, 2, 1_500]], short: [[95, 3, 1_000], [87, 4, 1_900], [42, 2, 3_000]], high: [[95, 2, 2_500], [88, 2, 4_500], [50, 2, 8_000]] }),
  ...rows('bonsai-2.5-27b', { off: [[90, 7, 280], [72, 3, 600], [45, 2, 1_200]], short: [[93, 4, 900], [86, 4, 1_100], [60, 2, 3_000]], low: [[93, 2, 1_200], [87, 2, 2_000], [66, 2, 4_500]], high: [[94, 2, 2_500], [90, 2, 4_500], [76, 2, 8_000]] }),
  ...rows('muse-glimmer-1.5-30b-3bit', { low: [[95, 7, 350], [93, 6, 900], [82, 5, 2_000]], high: [[96, 2, 1_500], [95, 4, 2_800], [94, 7, 4_600]], max: [[96, 1, 3_000], [95, 1, 6_000], [94, 2, 12_000]] }),
  ...rows('muse-glimmer-1.5-30b', { low: [[95, 7, 350], [94, 7, 900], [84, 5, 2_000]], high: [[96, 2, 1_500], [96, 4, 2_800], [95, 7, 4_600]], max: [[96, 1, 3_000], [96, 1, 6_000], [95, 2, 12_000]] }),
  ...rows('qwen4-35b', { low: [[94, 6, 900], [90, 5, 2_200], [70, 3, 4_000]], high: [[95, 2, 2_000], [93, 3, 4_000], [74, 7, 7_500]] }),
  ...rows('gemma-4-e4b', { off: [[86, 2, 160], [45, 2, 700], [10, 2, 1_200]], short: [[90, 2, 300], [60, 2, 1_100], [18, 2, 1_900]], high: [[90, 2, 1_500], [66, 2, 2_600], [24, 2, 5_000]] }),
  ...rows('gemma-4-e2b', { off: [[80, 2, 160], [32, 2, 700], [6, 2, 1_200]], short: [[85, 2, 300], [45, 2, 1_100], [10, 2, 1_900]], high: [[85, 2, 1_500], [50, 2, 2_600], [14, 2, 5_000]] }),
  ...rows('qwen3.5-4b', { off: [[88, 5, 170], [52, 5, 900], [12, 2, 1_600]], short: [[90, 2, 700], [64, 2, 1_800], [20, 2, 3_500]], high: [[90, 2, 2_500], [68, 2, 5_000], [26, 2, 9_000]] }),
  ...rows('qwen3.5-2b', { off: [[78, 2, 170], [30, 2, 900], [5, 2, 1_600]], short: [[82, 2, 700], [42, 2, 1_800], [9, 2, 3_500]], high: [[82, 2, 2_500], [46, 2, 5_000], [12, 2, 9_000]] }),
]
function rows(model: string, by: Partial<Record<Effort, [solved: number, cases: number, tokens: number][]>>): Result[] {
  return Object.entries(by).flatMap(([effort, steps]) => steps.map(([solved, cases, tokens], step) => ({ model, kind: 'any' as const, step: step as Weight, effort: effort as Effort, solved, cases, tokens })))
}

/** Someone who could do the task now. */
export interface Runner {
  id: string
  /** Its id in the catalogue, when it has one. */
  spec: string | null
  name: string
  efforts: Effort[]
  /** As `strength()` gives it. Only used for a model nobody has measured. */
  power: number
  /** Tokens per second. */
  write: number
  /** Seconds until it can begin: loading it, and reading the chat again. 0 when it is there. */
  change: number
  cloud?: boolean
  sees: boolean
  tools: boolean
}
export interface Expected { solved: number; seconds: number; cases: number }
export interface Choice { runner: Runner; effort: Effort; expected: Expected }

/** What is good enough: about 85 of 100. */
export const ENOUGH = 85
/** A few cases say little, so they are mixed with what one would guess. This many cases the guess is worth. */
const GUESS = 3
/** The tested ones by their size, for a model nobody has measured. Doing worse than its size promises is likelier than doing better. */
const LIKE: [power: number, spec: string][] = [[2, 'qwen3.5-2b'], [4, 'qwen3.5-4b'], [9, 'qwen3.5-9b'], [12, 'gemma-4-12b'], [20, 'qwen4-35b'], [27, 'muse-glimmer-1.5-30b']]
const UNKNOWN = 6
/** A strong model of the cloud, by what its makers and independent tests say. */
const CLOUD: [number, number, number] = [98, 97, 96]

/** What can be expected of a model with this work. `own`: what this computer has measured itself. */
export function expect(r: Runner, kind: WorkKind, step: Weight, effort: Effort, own: Result[] = []): Expected {
  const level = (all: Result[]): Result | undefined => all.find((x) => x.effort === effort) ?? [...all].sort((a, b) => far(a.effort, effort) - far(b.effort, effort))[0]
  const like = r.spec && START.some((x) => x.model === r.spec) ? r.spec : (LIKE.findLast(([p]) => p <= r.power * 1.05) ?? LIKE[0]!)[1]
  const base = level(START.filter((x) => x.model === like && x.step === step))!, guess = r.cloud ? CLOUD[step] : base.solved - (like === r.spec ? 0 : UNKNOWN)
  // Exactly this kind of work counts fully. Other kinds of the same weight say a little.
  const mine = own.filter((x) => (x.model === r.id || x.model === r.spec) && x.step === step && x.effort === effort), same = mine.filter((x) => x.kind === kind)
  const cases = same.reduce((n, x) => n + x.cases, 0), sum = same.reduce((n, x) => n + x.solved * x.cases, 0), written = same.reduce((n, x) => n + x.tokens * x.cases, 0)
  return { solved: (sum + guess * GUESS) / (cases + GUESS), cases, seconds: r.change + (written + base.tokens * GUESS) / (cases + GUESS) / Math.max(1, r.write) }
}
const ORDER: Effort[] = ['off', 'short', 'low', 'high', 'max']
const far = (a: Effort, b: Effort): number => Math.abs(ORDER.indexOf(a) - ORDER.indexOf(b))

/**
 * The quickest pair of model and level that solves enough, with the seconds for a change of model. When none does: the best one. `spare` points less than the best
 * don't count as worse, so nobody waits a minute for one point. Models in the cloud are only in the list when they may be used, and only win when nothing here is enough.
 */
export function pick(runners: Runner[], kind: WorkKind, step: Weight, o: { own?: Result[]; /** Only this level, or levels from this one on. */ only?: Effort; from?: Effort; enough?: number } = {}): Choice | null {
  const all = runners.flatMap((runner) => runner.efforts.filter((e) => (!o.only || e === o.only) && (!o.from || ORDER.indexOf(e) >= ORDER.indexOf(o.from))).map((effort): Choice => ({ runner, effort, expected: expect(runner, kind, step, effort, o.own) })))
  const quickest = (list: Choice[]): Choice | null => list.reduce<Choice | null>((a, b) => (!a || b.expected.seconds < a.expected.seconds ? b : a), null)
  const here = all.filter((c) => !c.runner.cloud), good = (c: Choice): boolean => c.expected.solved >= (o.enough ?? ENOUGH)
  const best = Math.max(0, ...here.map((c) => c.expected.solved))
  return quickest(here.filter(good)) ?? quickest(all.filter((c) => c.runner.cloud && good(c))) ?? quickest(here.filter((c) => c.expected.solved >= best - 3)) ?? quickest(all)
}
