import { languageOf } from './paint.ts'

/** What stands in a field, and what is marked in it. */
export interface Held { text: string; from: number; to: number }
/** What takes the place of a part of the text, and what is marked afterwards. */
export interface Put { at: [number, number]; words: string; from: number; to: number }

/** What one step to the right is in this file: a tab, or as many spaces as its lines use. */
export function stepOf(text: string): string {
  const count = new Map<string, number>()
  let was = 0
  for (const l of text.split('\n').slice(0, 2_000)) {
    const m = /^(\t+| +)(?=\S)/.exec(l)
    if (m?.[1]!.startsWith('\t')) count.set('\t', (count.get('\t') ?? 0) + 1)
    const wide = m && !m[1]!.startsWith('\t') ? m[1]!.length : 0, more = wide - was
    // One space more is the star of a remark, not a step.
    if (more >= 2 && more <= 8) count.set(' '.repeat(more), (count.get(' '.repeat(more)) ?? 0) + 1)
    if (l.trim()) was = wide
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '  '
}
/** The whole lines that are marked. One whose beginning is only just touched doesn't belong to them. */
/** Where the line of this place begins. */
const begins = (text: string, at: number): number => (at ? text.lastIndexOf('\n', at - 1) + 1 : 0)
function linesAt({ text, from, to }: Held): [number, number] {
  const last = to > from && text[to - 1] === '\n' ? to - 1 : to, end = text.indexOf('\n', last)
  return [begins(text, from), end < 0 ? text.length : end]
}
/** Every marked line changed by `each`, with the mark on the same words as before. */
function over(h: Held, each: (line: string) => string): Put {
  const at = linesAt(h), was = h.text.slice(...at).split('\n'), now = was.map(each), words = now.join('\n'), first = now[0]!.length - was[0]!.length
  return { at, words, from: Math.max(at[0], h.from + first), to: Math.max(at[0], h.to + words.length - (at[1] - at[0])) }
}
/** The Tab key: a step where the hand is, or all marked lines one step in or out. */
export function moved(h: Held, step: string, back: boolean): Put {
  if (back) return over(h, (l) => (l.startsWith(step) ? l.slice(step.length) : l.replace(/^(?:\t| {1,8})/, (s) => (s.length <= step.length ? '' : s.slice(step.length)))))
  if (h.text.slice(h.from, h.to).includes('\n')) return over(h, (l) => (l ? step + l : l))
  const start = begins(h.text, h.from), words = step === '\t' ? step : ' '.repeat(step.length - ((h.from - start) % step.length))
  return { at: [h.from, h.to], words, from: h.from + words.length, to: h.from + words.length }
}
/** The Enter key: the new line begins where the old one does, and one step further after something that opens. */
export function nextLine({ text, from, to }: Held, step: string): Put {
  const start = begins(text, from), before = text.slice(start, from), space = /^[ \t]*/.exec(before)![0], opens = /[{([]\s*$|:\s*$/.test(before) && !/^\s*(?:#|\/\/|\*)/.test(before), closes = /[{([]\s*$/.test(before) && /^[ \t]*[})\]]/.test(text.slice(to))
  const words = `\n${space}${opens ? step : ''}`, at = from + words.length
  return { at: [from, to], words: closes ? `${words}\n${space}` : words, from: at, to: at }
}
const HASH = new Set('py pyi rb sh bash zsh fish ps1 psm1 yml yaml toml r jl dockerfile makefile mk conf env nix tf hcl pl pm ex exs graphql gql cmake'.split(' ')), DASHES = new Set('sql lua hs elm'.split(' ')), TAGS = new Set('html htm xml svg md markdown'.split(' '))
/** What a remark begins and ends with in this kind of file. null: it has none. */
export function signsOf(path: string): [string, string] | null {
  const l = languageOf(path)
  if (['json', 'csv', 'tsv', 'txt', 'log', 'lock', ''].includes(l)) return null
  return HASH.has(l) ? ['#', ''] : DASHES.has(l) ? ['--', ''] : TAGS.has(l) ? ['<!--', '-->'] : l === 'css' ? ['/*', '*/'] : ['//', '']
}
/** Makes remarks out of the marked lines, or lines out of the remarks when all of them are some already. */
export function remarked(h: Held, [open, close]: [string, string]): Put {
  const lines = h.text.slice(...linesAt(h)).split('\n').filter((l) => l.trim()), is = (l: string): boolean => l.trimStart().startsWith(open) && l.trimEnd().endsWith(close)
  if (lines.length && lines.every(is)) return over(h, (l) => { if (!l.trim()) return l; const at = l.indexOf(open), rest = l.slice(at + open.length).replace(/^ /, ''); return l.slice(0, at) + (close ? rest.trimEnd().slice(0, -close.length).trimEnd() : rest) })
  // All signs stand below each other, where the line that is furthest left begins.
  const wide = Math.min(...lines.map((l) => /^[ \t]*/.exec(l)![0].length))
  return over(h, (l) => (l.trim() ? `${l.slice(0, wide)}${open} ${l.slice(wide)}${close ? ` ${close}` : ''}` : l))
}
export const applied = (text: string, p: Put): string => text.slice(0, p.at[0]) + p.words + text.slice(p.at[1])

/** A table out of a file with commas, semicolons or tabs. What stands in quotes stays together. */
export function cellsOf(text: string): string[][] {
  const first = text.slice(0, text.search(/\n|$/)), by = [',', ';', '\t'].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0], rows: string[][] = [[]]
  let cell = '', quoted = false
  const end = (): void => { rows.at(-1)!.push(cell); cell = '' }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++ } else quoted = false } else if (c === '"' && !cell) quoted = true
    else if (c === by) end()
    else if (c === '\n') { end(); rows.push([]) } else cell += c
  }
  if (cell || rows.at(-1)!.length) end()
  return rows.filter((r) => r.some((c) => c.trim()))
}
/** Reads the numbers of a column the way people and programs write them, and gives null for what is none. A comma parts thousands when it always stands before three digits. */
export function numbersOf(column: readonly string[]): (cell: string) => number | null {
  const bare = (cell: string): string => cell.trim().replace(/\s?[%€$£]$|^[€$£]\s?/g, ''), commas = column.map(bare).filter((c) => /^[-+\d.,]+$/.test(c) && c.includes(',')), thousands = commas.length > 0 && commas.every((c) => /^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(c))
  return (cell) => {
    const all = bare(cell), t = thousands ? all.replaceAll(',', '') : /^[-+]?\d{1,3}(?:\.\d{3})+,\d+$/.test(all) ? all.replaceAll('.', '') : all
    return /^[-+]?(?:\d{1,3}(?:[ ’']\d{3})+|\d+)(?:[.,]\d+)?$/.test(t) ? Number(t.replace(/[ ’']/g, '').replace(',', '.')) : null
  }
}
/** A README without the tags in it, which would only be read as text. What stands in code stays. */
export const withoutTags = (text: string): string => text.split(/(^ {0,3}(`{3,}|~{3,})[^]*?^ {0,3}\2[`~]*[ \t]*$|`[^`\n]+`)/m).filter((_, i) => i % 3 !== 2).map((t, i) => (i % 2 ? t : (t ?? '').replace(/<!--[^]*?-->/g, '').replace(/<br\s*\/?>/gi, '  \n').replace(/<\/?[a-z][a-z\d-]*(?:\s[^<>]*)?\/?>/gi, ''))).join('')
/** Where a link in a file of the project leads, from the folder of the project. null: out of it, or into the web. */
export function linkedFile(from: string, to: string): string | null {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(to)) return null
  let name = to.replace(/[?#].*$/, '')
  try { name = decodeURIComponent(name) } catch { /* as it stands */ }
  const out: string[] = name.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const p of name.split('/')) if (p === '..') { if (!out.length) return null; out.pop() } else if (p && p !== '.') out.push(p)
  return out.length ? out.join('/') : null
}
