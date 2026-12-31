import { EFFORTS, type Auto, type AutoNote, type AutoWhy, type Effort, type Grade, type Weight, type WorkKind } from '@app/shared'
import { goesOn, saysWrong, stepOf, type Grader, type Task } from './grade.ts'
import { ENOUGH, expect, pick, type Result, type Runner } from './table.ts'

/** After such a pause nobody waits for the old task any more, and what the engine had read is gone anyway. */
export const REST_MS = 10 * 60_000
/** A message this short, soon after an answer, belongs to the task before. */
const SHORT = 25
/** So many points more, or changing the model isn't worth the wait. */
const WORTH = 3
/** This close below a border it counts as the harder one. */
const EDGE = 0.02
/** For something easy this is enough. Nobody should wait for another model, or pay for one, because a small one says hello less well. */
const EASY_ENOUGH = 65

/** What this chat did last, as its log tells. */
export interface Before { modelId: string; effort: Effort; grade?: Grade; at: number }
export interface Now {
  auto: Auto
  modelId: string
  effort: Effort
  /** The model that answers first in new sessions. */
  usual: string | null
  runners: Runner[]
  /** Models elsewhere the user could be asked about. */
  askable: Runner[]
  own: Result[]
  /** The level that experience has shown to suit this model with this work. */
  level?: (model: string, kind: WorkKind, weight: Weight) => Effort | undefined
  /** How much harder this kind of work is than it looks. */
  lift?: (kind: WorkKind) => number
  /** The best model of the store for this computer that isn't there yet. */
  store: string | null
}
export interface Picked { modelId: string; effort: Effort; note: AutoNote }

const at = (e: Effort): number => EFFORTS.indexOf(e)
/** The user picks the longest level by hand or not at all. */
const LEVELS: Effort[] = EFFORTS.filter((e) => e !== 'max')
const becauseOf = (why: AutoWhy, name: string): string => ({
  hard: `because this looks hard for ${name}`, tests: 'because the test failed twice', same: `because ${name} kept doing the same thing`, 'gave-up': `because ${name} gave up`,
  limit: `because ${name} thought for too long and gave no answer`, again: 'because you asked again', wrong: 'because you said it was wrong', user: 'because you chose it', offline: 'because there is no internet', easy: '', store: '',
})[why]

/** How much the model can choose from: its levels without the longest, or the one of the user. */
function levelsOf(r: Runner, now: Now): Effort[] {
  if (now.auto.effort) { const all = r.efforts.filter((e) => LEVELS.includes(e)); return all.length ? all : r.efforts.slice(0, 1) }
  return [r.efforts.findLast((e) => at(e) <= at(now.effort)) ?? r.efforts[0] ?? 'off']
}
/** The weight a grade stands for. Close below a border it counts as the harder one. */
export const stepWith = (g: Grade): Weight => weightOf(g)
const weightOf = (g: Grade): Weight => stepOf(g.hard + EDGE)

/**
 * Picks model and thinking before an answer begins. The grade says how hard the task is, the numbers say who solves such tasks, and in how many seconds.
 * Inside one task it only ever goes up. A new task starts from the usual model again.
 */
export async function decide(now: Now, task: Task, last: Before | null, o: { grader: Grader; again: boolean; at: number }): Promise<Picked> {
  const fresh = !last || o.at - last.at > REST_MS, wrong = !fresh && saysWrong(task.text), words = task.text.trim().split(/\s+/).length
  const same = !fresh && (o.again || wrong || goesOn(task.text) || words <= SHORT), before = same ? last?.grade : undefined
  const found = await o.grader.grade({ ...task, ...(before ? { before } : {}) }), lift = found === before ? 0 : now.lift?.(found.kind) ?? 0, own = lift ? { ...found, hard: Math.min(1, Math.round((found.hard + lift) * 100) / 100) } : found
  const grade = o.again && before ? before : own, step = weightOf(grade)
  // What was learned only counts where the app picks the thinking.
  const learned = (r: Runner, all: Effort[]): Effort[] => { const e = now.auto.effort ? now.level?.(r.id, grade.kind, step) : undefined; return e && all.includes(e) ? [e] : all }
  const here = now.runners.find((r) => r.id === now.modelId), usual = now.runners.find((r) => r.id === now.usual)
  const stay: Picked = { modelId: now.modelId, effort: now.effort, note: { why: 'easy', grade } }
  if (!here) return stay
  if (last && same && (o.again || wrong)) return climb({ ...now, modelId: last.modelId, effort: last.effort }, grade, o.again ? 'again' : 'wrong', new Set([key(last)])) ?? stay
  // After a rest everything has to be read again anyway, whoever answers. And a new task goes back to the usual one, however long that takes.
  const runners = (now.auto.model ? now.runners : [here]).filter((r) => (!r.cloud || step === 2 || r === here) && (!same || r === here || (!r.cloud || !here.cloud) && expect(r, grade.kind, 2, 'high', now.own).solved > expect(here, grade.kind, 2, 'high', now.own).solved + WORTH))
    .map((r) => ({ ...r, efforts: learned(r, levelsOf(r, now)), ...(!same && (r === usual || fresh) ? { change: Math.min(r.change, r === usual ? 0 : r.change) } : {}) }))
  const best = pick(runners, grade.kind, step, { own: now.own, ...(step === 0 ? { enough: EASY_ENOUGH } : {}) })
  if (!best) return stay
  // A model the user chose was not picked over another one, so nothing is said about it.
  const from = same || !usual || !now.auto.model ? here : usual, solved = best.expected.solved
  const note: AutoNote = { why: best.runner.id === from.id ? 'easy' : 'hard', grade }
  if (best.runner.id !== from.id && at(best.effort) >= 0) Object.assign(note, { from: { modelId: from.id, effort: now.effort }, text: `${best.runner.name} answers, ${becauseOf('hard', from.name)}.`, stay: from.id })
  // Said once for a task, not again with each small word about it.
  else if (step === 2 && solved < ENOUGH && now.auto.model && (found !== before || wrong || o.again)) Object.assign(note, better(now, grade, best.runner))
  return { modelId: best.runner.id, effort: best.effort, note }
}

/** Nothing here is good enough for it. One plain sentence about who would be, and never more than that. */
function better(now: Now, grade: Grade, than: Runner): Partial<AutoNote> {
  const ask = pick(now.askable, grade.kind, 2, { own: now.own })
  if (ask) return { offer: { modelId: ask.runner.id, name: ask.runner.name }, text: `This looks hard for ${than.name}.` }
  return now.store ? { why: 'store', text: `This is hard for ${than.name}. ${now.store} from the store would suit such tasks better.` } : {}
}

export const key = (p: { modelId: string; effort: Effort }): string => `${p.modelId} ${p.effort}`
/**
 * It showed that this model can't do it as it is. One step up: first more thinking, then a stronger model, then the cloud. Never back to what was tried in this task.
 * null: there is nothing better, so it goes on as well as it can.
 */
export function climb(now: Now, grade: Grade, why: AutoWhy, tried: Set<string>): Picked | null {
  const here = now.runners.find((r) => r.id === now.modelId)
  if (!here) return null
  const step = Math.max(1, weightOf(grade)) as Weight, name = here.name, from = { modelId: now.modelId, effort: now.effort }
  // Thinking for too long isn't cured by more of it.
  if (now.auto.effort && why !== 'limit') {
    // Each step costs a failure, so what is proven goes to the top at once. A wish of the user goes up by one.
    const more = here.efforts.filter((e) => at(e) > at(now.effort) && LEVELS.includes(e) && !tried.has(key({ modelId: here.id, effort: e }))), next = why === 'again' || why === 'wrong' ? more[0] : more.at(-1)
    if (next) return { modelId: here.id, effort: next, note: { why, from, grade, text: `${name} thinks longer now, ${becauseOf(why, 'it')}.` } }
  }
  if (!now.auto.model) return null
  const solves = (r: Runner): number => Math.max(...levelsOf(r, now).map((e) => expect(r, grade.kind, step, e, now.own).solved)), mine = solves(here)
  const stronger = now.runners.filter((r) => r !== here && solves(r) > mine + WORTH).map((r) => ({ ...r, efforts: levelsOf(r, now).filter((e) => !tried.has(key({ modelId: r.id, effort: e }))) })).filter((r) => r.efforts.length)
  const next = pick(stronger, grade.kind, step, { own: now.own })
  if (next) return { modelId: next.runner.id, effort: next.effort, note: { why, from, grade, text: `${next.runner.name} took over, ${becauseOf(why, name)}.`, stay: here.id } }
  const more = better(now, grade, here)
  return more.offer || more.why === 'store' ? { ...from, note: { ...{ why, grade }, ...more } } : null
}
