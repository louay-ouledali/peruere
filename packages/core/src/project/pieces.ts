import { createHash } from 'node:crypto'
import { structuredPatch } from 'diff'
import type { ChangePiece } from '@app/shared'

const hash = (t: string | Buffer): string => createHash('sha256').update(t).digest('hex')
/** A file as it is, or '' when it isn't there. */
export const markOf = (data: Buffer | null): string => (data ? hash(data) : '')
const bare = (l: string): string => l.replace(/\r?\n$/, ''), cut = (t: string): string[] => (t ? t.split(/(?<=\n)/) : [])
/** How most lines end, or null when there is only one line. */
const endOf = (t: string): '\r\n' | '\n' | null => { const all = t.split('\n').length - 1, two = t.split('\r\n').length - 1; return !all ? null : two * 2 > all ? '\r\n' : '\n' }
/** Git gives a saved file out with the line ends of Windows, and many programs write the short ones. Only the words count then, or every line would be another one. */
export const withEndsOf = (old: string, now: string): string => { const a = endOf(old), b = endOf(now); return a && b && a !== b ? old.replace(/\r?\n/g, b) : old }

/** null: too different to be compared in a moment. */
export function piecesOf(old: string, now: string): ChangePiece[] | null {
  const patch = structuredPatch('a', 'b', withEndsOf(old, now), now, undefined, undefined, { context: 3, timeout: 1_000 }) as { hunks: { oldStart: number; newStart: number; lines: string[] }[] } | undefined
  if (!patch) return null
  const seen = new Map<string, number>()
  return patch.hunks.map((h) => {
    const lines = h.lines.filter((l) => !l.startsWith('\\')).map((l) => ({ sign: l[0] as '+' | '-' | ' ', text: l.slice(1).replace(/\r$/, '') })), words = hash(lines.filter((l) => l.sign !== ' ').map((l) => l.sign + l.text).join('\n')).slice(0, 16), n = (seen.get(words) ?? 0) + 1
    seen.set(words, n)
    return { id: n > 1 ? `${words}-${n}` : words, was: h.oldStart, is: h.newStart, lines }
  })
}
/** The text with one piece as it was before. Every other line stays byte for byte. */
export function without(old: string, now: string, piece: ChangePiece): string {
  const a = cut(withEndsOf(old, now)), b = cut(now), out: string[] = []
  let was = piece.was - 1, is = piece.is - 1
  const from = is, wrong = (): never => { throw new Error('This piece is no longer there as you saw it. Look at the file again.') }
  for (const l of piece.lines) {
    if (l.sign !== '-') { if (bare(b[is] ?? '\0') !== l.text) wrong(); if (l.sign === ' ') out.push(b[is]!); is++ }
    if (l.sign !== '+') { if (bare(a[was] ?? '\0') !== l.text) wrong(); if (l.sign === '-') out.push(a[was]!); was++ }
  }
  const eol = b.filter((l) => l.endsWith('\r\n')).length * 2 > b.length ? '\r\n' : '\n', all = [...b.slice(0, from), ...out, ...b.slice(is)]
  // Only the last line of a file may have no end.
  return all.map((l, i) => (i < all.length - 1 && !l.endsWith('\n') ? l + eol : l)).join('')
}
