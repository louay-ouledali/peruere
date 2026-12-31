import type { AccountClass, AccountLeave, ExamResult, InstalledModel } from '@app/shared'
import { ENOUGH, EXAM, ROUND, ROUNDS, sit, type AskModel } from './exam.ts'
import type { Who } from './guard.ts'
import type { AccountStep } from './steps.ts'

/** A result that comes with the app. It belongs to one file, one effort and one version of the exam. */
export interface Shipped { /** Of the weights alone. */ bytes: number; effort: string; exam: number; result: ExamResult }
/** By the id in the catalogue, measured with the app's own files and settings. Muse did all three rounds. Gemma stopped after one, because a single wrong step decides. */
export const SHIPPED: Record<string, Shipped[]> = {
  'gemma-4-12b': [{ bytes: 6_716_356_800, effort: 'off', exam: 2, result: { tried: 30, right: 22, wrong: 8, needless: 0, at: '2026-12-27T17:58:00.000Z' } }],
  'muse-glimmer-1.5-30b-3bit': [{ bytes: 12_627_774_976, effort: 'low', exam: 2, result: { tried: 90, right: 86, wrong: 0, needless: 4, at: '2026-12-27T17:57:00.000Z' } }],
}
/** A draft or the part that sees changes no answer to words, so a model with or without them is the same one. */
export const weightsOf = (files: Pick<InstalledModel['files'][number], 'role' | 'bytes'>[]): number => files.reduce((sum, f) => sum + (f.role === 'weights' ? f.bytes : 0), 0)
export const CASES_IN_ALL = ROUND * ROUNDS
/** The result that fits best. `same`: file, effort and exam are the ones that were tried, so it counts as if it had been done here. Any other only says who has made mistakes. */
export function shippedFor(all: Shipped[] | undefined, bytes: number | null, effort: string): { result: ExamResult; same: boolean } | null {
  const same = all?.find((s) => s.bytes === bytes && s.effort === effort && s.exam === EXAM), any = same ?? all?.find((s) => s.result.wrong > 0) ?? all?.[0]
  return any ? { result: any.result, same: !!same } : null
}
/** Measured, never taken from a name. One wrong step is enough, and good is only who did all rounds. */
export function classOf(r: ExamResult | null, shipped = false): AccountClass {
  if (!r || !r.tried) return 'new'
  if (r.wrong) return 'asks'
  if (shipped || r.tried < CASES_IN_ALL) return 'new'
  return r.right / r.tried >= ENOUGH ? 'free' : 'asks'
}
interface Kept { results: Record<string, ExamResult>; leaves: (AccountLeave & { model: string })[] }
interface TrustOptions { read: () => unknown; write: (k: Kept) => void; onChange?: () => void }
/** How far each model is trusted with accounts, and what the user allowed. The key of a result holds the file, its size, the thinking and the exam, so a change of one of them asks for a new exam. */
export class Trust {
  #o: TrustOptions
  #k: Kept
  constructor(o: TrustOptions) { this.#o = o; const k = o.read() as Partial<Kept> | null; this.#k = { results: k?.results ?? {}, leaves: k?.leaves ?? [] } }
  #save(): void { this.#o.write(this.#k); this.#o.onChange?.() }
  static key(modelId: string, bytes: number | null, effort: string): string { return `${EXAM}|${bytes ?? ''}|${effort}|${modelId}` }
  result(key: string): ExamResult | null { return Object.hasOwn(this.#k.results, key) ? this.#k.results[key]! : null }
  done(key: string): boolean { const r = this.result(key); return !!r && (r.tried >= CASES_IN_ALL || (r.wrong > 0 && r.tried % ROUND === 0)) }
  leaves(): AccountLeave[] { return this.#k.leaves.map(({ model: _, ...l }) => l) }
  static #leave(who: Who, s: AccountStep): string { return `${who.id}|${s.wants}|${s.at}` }
  allowed(who: Who, s: AccountStep): boolean { return this.#k.leaves.some((l) => l.key === Trust.#leave(who, s)) }
  /** Only the user does this, on a card or in the settings. What is final, or not understood, can't be allowed for good. */
  allow(who: Who, s: AccountStep): void {
    if (s.final || s.unsure || s.asks || this.allowed(who, s)) return
    this.#k.leaves.push({ key: Trust.#leave(who, s), model: who.id, name: who.name, deed: s.deed, at: s.at })
    this.#save()
  }
  forget(key: string): void { this.#k.leaves = this.#k.leaves.filter((l) => l.key !== key); this.#save() }
  regret(modelId: string): void { if (this.#k.leaves.some((l) => l.model === modelId)) { this.#k.leaves = this.#k.leaves.filter((l) => l.model !== modelId); this.#save() } }

  /** One more case. It goes on where it stopped the last time, and a case that was broken off doesn't count. */
  async next(key: string, ask: AskModel, signal: AbortSignal): Promise<void> {
    const r = this.result(key) ?? { tried: 0, right: 0, wrong: 0, needless: 0, at: '' }, out = await sit(r.tried, ask, signal)
    signal.throwIfAborted()
    this.#k.results[key] = { tried: r.tried + 1, right: r.right + (out === 'right' ? 1 : 0), wrong: r.wrong + (out === 'wrong' ? 1 : 0), needless: r.needless + (out === 'needless' ? 1 : 0), at: new Date().toISOString() }
    this.#save()
  }
}
