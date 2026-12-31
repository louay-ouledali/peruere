import type { AnswerStats, Half, Share } from '@app/shared'
import { add } from '../connector/prices.ts'

/** Writes down which model did what. */
export function share(total: AnswerStats, half: Half, modelId: string, s: AnswerStats): void {
  const all = (total.shares ??= [])
  let mine = all.find((x) => x.modelId === modelId && x.half === half)
  if (!mine) all.push(mine = { modelId, half, calls: 0, readTokens: 0, cachedTokens: 0, writtenTokens: 0, seconds: 0 })
  mine.calls++; mine.readTokens += s.readTokens; mine.cachedTokens += s.cachedTokens; mine.writtenTokens += s.writtenTokens; mine.seconds += s.seconds
  const cost = add(mine.cost, s.cost)
  if (cost !== undefined) mine.cost = cost
}
/**
 * What the strong one alone would have cost: what it did cost, and the calls of the light one at its price. That is rough. Both count tokens in their own way,
 * and alone it would have carried one long conversation instead of many short ones. undefined when a part of it can't be known.
 */
export function strongAlone(shares: Share[] | undefined, worth: (u: { read: number; cached: number; written: number }) => number | null): number | undefined {
  let usd = 0
  for (const s of shares ?? []) {
    if (s.half === 'strong') { if (s.cost === null) return undefined; usd += s.cost?.usd ?? 0; continue }
    const w = worth({ read: s.readTokens, cached: s.cachedTokens, written: s.writtenTokens })
    if (w === null) return undefined
    usd += w
  }
  return shares?.length ? usd : undefined
}
