import { fold } from '../sessions/search.ts'

const parts = new Intl.Segmenter(undefined, { granularity: 'word' })
/** Words that say little by themselves, and those a model puts around what somebody said. */
const FILLER = new Set('user users their they them the and for with that this these those from into about have has had are was were been being is his her its our your you who what when where which will would should could can may not only also always never very more most some any all than then there here like likes liked prefer prefers preferred want wants wanted wish wishes called named name uses using used'.split(' '))

/** The words of a text that carry something, each as it was written and as it is compared. Works for all languages, also those without spaces. */
export function wordsOf(text: string): { was: string; is: string; first: boolean }[] {
  const out: { was: string; is: string; first: boolean }[] = []
  let first = true
  for (const s of parts.segment(text)) {
    if (!s.isWordLike) continue
    const is = fold(s.segment).replace(/['\u2019]s$/, '')
    if ((is.length > 2 || /\d|[^\x00-\u024f]/.test(is)) && !FILLER.has(is)) out.push({ was: s.segment, is, first })
    first = false
  }
  return out
}
/** The same word, also with another ending. */
export function same(a: string, b: string): boolean {
  if (a === b) return true
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  return short.length > 3 && !/\d/.test(long) && long.length - short.length < 4 && long.startsWith(short)
}
/** Names, numbers and addresses: what can't be a word of the model's own. */
const hard = (w: { was: string; first: boolean }): boolean => /[\d@/\\._]/.test(w.was) || (!w.first && w.was !== w.was.toLowerCase())

/** Whether the user said this themselves. Every name, number and address has to be in their words, and at least half of the rest. */
export function saidBy(user: string, text: string): boolean {
  const all = wordsOf(text), theirs = [...new Set(wordsOf(user).map((w) => w.is))], there = all.filter((w) => theirs.some((t) => same(t, w.is)))
  return all.length > 0 && there.length > 0 && there.length * 2 >= all.length && all.every((w) => !hard(w) || there.includes(w))
}
/** At least one word that carries something stands in both. */
export function sharesWord(a: string, b: string): boolean { const x = wordsOf(a), y = wordsOf(b); return x.some((w) => y.some((v) => same(v.is, w.is))) }
const EVENT = /\b(?:meetings?|appointments?|calls?|interviews?|dinner|lunch|breakfast|visits?|flights?|trains?|trips?|exams?|party|presentations?|dentist|doctor|sees|meets)\b/i, REGULAR = /\b(?:weekly|daily|monthly|regular|usual|every)\b/i
const VALUE = String.raw`(?:\d+(?:[.:]\d+)?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)`
/**
 * A sentence without the value it states, as in “the price is 40” or “opens at 10”. Two with the same rest say the same thing with another value,
 * so the newer one replaces the older. A number that names something, as in “invoice 105”, stays. null: no value is stated. English only; in other words nothing is replaced.
 */
export function frame(text: string): string | null {
  // Two appointments are two, also with the same person. Only one that comes again and again can have moved.
  if (EVENT.test(text) && !REGULAR.test(text)) return null
  const t = fold(text).replace(/[\s.!]+$/, ''), out = t.replace(new RegExp(String.raw`\b(is|are|takes|costs|at|on|by|from|until|now)((?: (?:on|at|by))?) ${VALUE}(?: ${VALUE})*\b`, 'g'), '$1$2 ~')
  return out === t ? null : out
}
/** How much two texts share, from 0 to 1. */
export function alike(a: string, b: string): number {
  const x = [...new Set(wordsOf(a).map((w) => w.is))], y = [...new Set(wordsOf(b).map((w) => w.is))]
  const both = x.filter((w) => y.some((v) => same(v, w))).length
  return both ? both / Math.max(1, x.length + y.length - both) : 0
}
