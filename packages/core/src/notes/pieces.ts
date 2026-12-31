import { createHash } from 'node:crypto'
import { diffArrays } from 'diff'
import type { NotePiece } from '@app/shared'

/** So many lines of the old text, from `at` on (counted from 0), became others. */
export interface Span { at: number; was: string[]; now: string[] }
export const linesOf = (text: string): string[] => text.split('\n')

/** null: too different to be compared in a moment. */
export function spans(a: string[], b: string[]): Span[] | null {
  const parts = diffArrays(a, b, { timeout: 1_000 })
  if (!parts) return null
  const out: Span[] = []
  let at = 0, open: Span | null = null
  for (const p of parts) {
    if (!p.added && !p.removed) { at += p.value.length; open = null; continue }
    if (!open) out.push(open = { at, was: [], now: [] })
    if (p.added) open.now.push(...p.value); else { open.was.push(...p.value); at += p.value.length }
  }
  return out
}
/** The lines with these changes. All of them were found in the same lines. */
export function applied(lines: string[], all: Span[]): string[] {
  const out: string[] = []
  let at = 0
  for (const s of all) { out.push(...lines.slice(at, s.at), ...s.now); at = s.at + s.was.length }
  return [...out, ...lines.slice(at)]
}
/** Where a change belongs after somebody else changed the same text. null: they changed this place too. */
export function moved(s: Span, others: Span[]): Span | null {
  const end = s.at + s.was.length
  let by = 0
  for (const o of others) {
    const oEnd = o.at + o.was.length
    if (o.at < end && oEnd > s.at) return null
    // What they put at the same place comes first.
    if (oEnd <= s.at) by += o.now.length - o.was.length
  }
  return { ...s, at: s.at + by }
}
/** The changes with a name for each, and where they stand in the text of now. */
export function shown(all: Span[], others: Span[]): { span: Span; to: Span | null; piece: NotePiece }[] {
  const seen = new Map<string, number>()
  return all.map((span) => {
    const words = createHash('sha256').update(JSON.stringify([span.was, span.now])).digest('hex').slice(0, 16), n = (seen.get(words) ?? 0) + 1, to = moved(span, others)
    seen.set(words, n)
    // A place that is gone is shown where it stood, as well as that can be said.
    const line = to?.at ?? others.reduce((at, o) => (o.at + o.was.length <= span.at ? at + o.now.length - o.was.length : at), span.at)
    return { span, to, piece: { id: n > 1 ? `${words}-${n}` : words, line: line + 1, was: span.was, now: span.now, ...(to ? {} : { clash: true as const }) } }
  })
}
