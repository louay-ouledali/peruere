/**
 * Puts a change where it belongs when only the spaces of a model were wrong. Small models lose many tries there.
 * It only does so when there is exactly one such place, and when it is clear how the indentation moves. In every other case nothing is changed.
 */

/** Files in which the spaces at the start of a line mean something. There every line has to move by the same. */
const MEANS = /(?:\.(?:py|pyi|pyw|pyx|ya?ml|mk|mak|make|sass|styl|pug|jade|haml|slim|coffee|nim|gd|hs|lhs|elm|fsx?|fsi|rst|md|markdown|feature|tsv|diff|patch)|(?:^|[\\/])(?:gnu)?makefile[^\\/]*)$/i
const spacesMean = (name: string): boolean => MEANS.test(name)

const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()
const indentOf = (s: string): string => /^[ \t]*/.exec(s)![0]
/** The lines without the empty ones around them, and how many those were. */
function core(text: string): { lines: string[]; before: number; after: number } {
  const all = text.split('\n')
  let from = 0, to = all.length
  while (from < to && !all[from]!.trim()) from++
  while (to > from && !all[to - 1]!.trim()) to--
  return { lines: all.slice(from, to), before: from, after: all.length - to }
}

type Move = (indent: string) => string | null
/** How often one sign stands there, when it is the only one. */
const run = (s: string): { sign: string; n: number } | null => (s === '' ? { sign: '', n: 0 } : [...s].every((c) => c === s[0]) ? { sign: s[0]!, n: s.length } : null)
/** Such as two spaces for one tab: the same in every line. */
function ratio(pairs: [string, string][]): Move | null {
  let from = '', to = '', a = 0, b = 0
  for (const [o, f] of pairs) {
    const x = run(o), y = run(f)
    if (!x || !y || !x.n !== !y.n) return null
    if (!x.n) continue
    if (!a) { from = x.sign; to = y.sign; a = x.n; b = y.n } else if (x.sign !== from || y.sign !== to || x.n * b !== y.n * a) return null
  }
  if (!a) return null
  return (indent) => { const x = run(indent); if (!x || (x.n && x.sign !== from)) return null; const n = (x.n * b) / a; return Number.isInteger(n) ? to.repeat(n) : null }
}
/** What turns the indentation of the model into the one of the file. null: no one way fits all lines. */
function moveOf(pairs: [old: string, file: string][], strict: boolean): Move | null {
  if (!pairs.length) return null
  const [p, q] = pairs.reduce((m, x) => (x[0].length < m[0].length ? x : m)), behind = (s: string, head: string): string | null => (s.startsWith(head) ? s.slice(head.length) : null)
  const same = pairs.every(([o, f]) => { const x = behind(o, p); return x !== null && x === behind(f, q) })
  if (same) {
    const more = q.endsWith(p) ? q.slice(0, q.length - p.length) : null, less = more === null && p.endsWith(q) ? p.slice(0, p.length - q.length) : null, swaps = more === null && less === null
    return (indent) => {
      const rest = behind(indent, p)
      // Tabs in place of spaces: what goes further in would be a mixture, and here that means something.
      if (rest !== null) return swaps && strict && rest ? null : q + rest
      return more !== null ? more + indent : less !== null ? behind(indent, less) : null
    }
  }
  if (strict) return null
  const whole = ratio(pairs)
  if (whole) return whole
  if (!pairs.every(([o, f]) => o.startsWith(p) && f.startsWith(q))) return null
  const inner = ratio(pairs.map(([o, f]) => [o.slice(p.length), f.slice(q.length)]))
  return inner && ((indent) => { const rest = behind(indent, p), to = rest === null ? null : inner(rest); return to === null ? null : q + to })
}

interface Fitted { text: string; /** The first line of the change, from 1. */ line: number; /** How many lines it has now. */ lines: number }
/** The text with the change in it, or null. `old` and `fresh` have plain line ends. */
export function fitted(text: string, old: string, fresh: string, name = ''): Fitted | null {
  const is = core(old), will = core(fresh), n = is.lines.length, file = text.split(/(?<=\n)/)
  if (!n || file.length > 50_000) return null
  const bare = file.map((l) => l.replace(/\r?\n$/, '')), flats = bare.map(flat), wanted = is.lines.map(flat)
  // The change is about the spaces themselves, so taking them from the file would undo it.
  if (will.lines.length === n && will.lines.every((l, i) => flat(l) === wanted[i])) return null
  const spots = flats.flatMap((l, i) => (l === wanted[0] && wanted.every((w, k) => flats[i + k] === w) ? [i] : []))
  if (spots.length !== 1) return null
  const at = spots[0]!, here = bare.slice(at, at + n)
  const move = moveOf(is.lines.flatMap((l, i): [string, string][] => (l.trim() ? [[indentOf(l), indentOf(here[i]!)]] : [])), spacesMean(name))
  if (!move) return null
  // Empty lines around it that the model took away have to be there. That can't be told from here.
  const gone = !will.lines.length
  if (!gone && (will.before < is.before || will.after < is.after)) return null
  const out: string[] = []
  /** Lines that stay as they were are taken from the file, whole. From the front and from the back, so equal lines in between don't get mixed up. */
  let head = 0, tail = 0
  while (head < Math.min(n, will.lines.length) && is.lines[head] === will.lines[head]) head++
  while (tail < Math.min(n, will.lines.length) - head && is.lines[n - 1 - tail] === will.lines[will.lines.length - 1 - tail]) tail++
  for (const [i, l] of will.lines.entries()) {
    const back = will.lines.length - 1 - i, stays = i < head ? here[i]! : back < tail ? here[n - 1 - back]! : null
    if (stays !== null) { out.push(stays); continue }
    if (!l.trim()) { out.push(''); continue }
    const indent = move(indentOf(l))
    if (indent === null) return null
    out.push(indent + l.slice(indentOf(l).length))
  }
  const blank = (k: number): string[] => Array.from({ length: k }, () => ''), lines = gone ? [] : [...blank(will.before - is.before), ...out, ...blank(will.after - is.after)]
  const ends = file.filter((l) => l.endsWith('\n')), crlf = ends.filter((l) => l.endsWith('\r\n')).length * 2 > ends.length, eol = /\r?\n$/.exec(file[at]!)?.[0] ?? (crlf ? '\r\n' : '\n')
  // The last line keeps the end it had. A deletion takes the lines with their ends when the model did so.
  const last = /\r?\n$/.exec(file[at + n - 1]!)?.[0] ?? '', put = gone ? (is.after ? '' : last) : lines.join(eol) + last
  const result = file.slice(0, at).join('') + put + file.slice(at + n).join('')
  return result === text ? null : { text: result, line: at + 1, lines: lines.length }
}
