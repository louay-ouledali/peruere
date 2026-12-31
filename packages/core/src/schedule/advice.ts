import type { Effort, ModelAdvice, ModelPick, TaskKind } from '@app/shared'
import { bytes } from '../util/text.ts'

export interface Candidate {
  id: string
  name: string
  /** What it is known to be good at, best first. null when nobody says. */
  strengths: TaskKind[] | null
  /** How capable it is likely to be, from its size. */
  power: number
  bytes: number
  tools: boolean
  /** What it can use on this computer with the usual window. */
  efforts: Effort[]
}
export interface Wanted { work: TaskKind; hard: boolean; tools: boolean }

/** How capable a model should be, so that nobody has to look over its shoulder. A small one is enough for most chores, and code needs more. */
function enough({ work, hard }: Wanted): number {
  if (work === 'small-jobs') return 1.5
  if (work === 'code' || work === 'tools') return hard ? 18 : 7
  return hard ? 11 : 3
}
/** Asks a model to think, but not longer than the work is worth. */
function effortFor(c: Candidate, hard: boolean): Effort {
  const wanted: Effort[] = hard ? ['high', 'low', 'max', 'short', 'off'] : ['low', 'short', 'off', 'high', 'max']
  return wanted.find((e) => c.efforts.includes(e)) ?? 'off'
}
const able = (c: Candidate, w: Wanted): boolean => c.efforts.length > 0 && (!w.tools || c.tools)
const good = (c: Candidate, w: Wanted): boolean => !c.strengths || c.strengths.includes(w.work) || (w.work === 'small-jobs' && c.strengths.includes('chat'))
const lighterFirst = (a: Candidate, b: Candidate): number => a.bytes - b.bytes
const strongerFirst = (a: Candidate, b: Candidate): number => b.power - a.power

/**
 * Which model suits a kind of work. An easy task goes to the lightest model that is good enough for it, a hard one to the strongest.
 * `here` are the models on this computer, `own` is the model of the chat when it runs elsewhere, `store` what could be downloaded and fits.
 */
export function advise(w: Wanted, here: Candidate[], own: Candidate | null, store: Candidate[]): ModelAdvice {
  const can = here.filter((c) => able(c, w)), fit = can.filter((c) => good(c, w) && c.power >= enough(w)), pool = fit.length ? fit : can.filter((c) => good(c, w)).length ? can.filter((c) => good(c, w)) : can
  const order = [...pool].sort(w.hard || !fit.length ? strongerFirst : lighterFirst), first = order[0]
  const rest = [...order.slice(1), ...can.filter((c) => !order.includes(c)).sort(strongerFirst)]
  const pick = (c: Candidate, why: string): ModelPick => ({ modelId: c.id, name: c.name, effort: effortFor(c, w.hard), why })
  const best = first
    ? pick(first, !fit.length ? 'The best one on this computer for this, but it may be too weak. Look at what it does the first few times.'
      : can.length === 1 ? 'The only model on this computer that can do this.'
        : w.hard ? 'The strongest model on this computer for this kind of work.' : 'The lightest model on this computer that is good enough for this.')
    : own && able(own, w) ? pick(own, 'The model of this chat. There is no model on this computer that could do it.') : null
  // Something lighter helps only when the work is easy, and only when it is clearly lighter.
  const least = first ? first.bytes * 0.6 : Number.POSITIVE_INFINITY
  const light = first && w.hard ? undefined : store.filter((c) => able(c, w) && good(c, w) && c.power >= enough(w) && c.bytes <= least && !here.some((h) => h.id === c.id)).sort(w.hard ? strongerFirst : lighterFirst)[0]
  return {
    best,
    others: rest.map((c) => pick(c, good(c, w) && c.power >= enough(w) ? (first && c.power > first.power ? 'Stronger, and slower.' : 'Good enough for this too.') : 'Not made for this kind of work, or too weak for it.')),
    lighter: light ? { specId: light.id, name: light.name, bytes: light.bytes, why: first ? `${bytes(light.bytes)} instead of ${bytes(first.bytes)}, and good enough for this.` : `${bytes(light.bytes)} to download, and it would run on this computer.` } : null,
  }
}
