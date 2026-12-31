import { terms, wanted } from '../web/passages.ts'

/** Letters and digits only, small and without accents, and where each one stood. */
function bare(text: string): { text: string; at: number[] } {
  const out: string[] = [], at: number[] = []
  let i = 0, gap = false
  for (const c of text) {
    const s = c.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
    if (/[\p{L}\p{N}]/u.test(s)) { gap = false; for (const x of s) if (/[\p{L}\p{N}]/u.test(x)) { out.push(x); for (let k = 0; k < x.length; k++) at.push(i) } }
    else if (!gap) { gap = true; out.push(' '); at.push(i) }
    i += c.length
  }
  return { text: out.join(''), at }
}
const DENSE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}]/u
const tidy = (s: string): string => s.replace(/^#+\s+/, '').replace(/\s+/g, ' ').trim()

/** A page, ready for looking up many quotes in it. */
export class Lookup {
  #page: string
  #bare: { text: string; at: number[] }
  #sentences: { text: string; terms: Set<string> }[] | null = null
  constructor(page: string) { this.#page = page; this.#bare = bare(page) }
  /**
   * The words of the page that a model quoted, or null when they don't stand there. What comes back is always copied from the page, never from the model:
   * small models change a comma or a word, and then the sentence that was meant is taken as it really is.
   */
  find(quote: string): string | null {
    const parts = quote.split(/\s*(?:\[?(?:\.\.\.|…)\]?)\s*/).filter((p) => /[\p{L}\p{N}]/u.test(p))
    let from = 0
    const real: string[] = []
    for (const p of parts) { const hit = this.#exact(p, from); if (!hit) return parts.length === 1 ? this.#near(quote) : null; real.push(hit.text); from = hit.end }
    return real.length ? real.join(' … ').slice(0, 600) : null
  }
  #exact(part: string, from: number): { text: string; end: number } | null {
    const { text, at } = this.#bare, want = bare(part).text.trim(), dense = DENSE.test(want)
    if (want.length < (dense ? 4 : 8)) return null
    for (let i = text.indexOf(want, from); i >= 0; i = text.indexOf(want, i + 1)) {
      const end = i + want.length
      // Whole words only. Otherwise "30 metres" would be found in "330 metres".
      if (!dense && ((i > 0 && text[i - 1] !== ' ') || (end < text.length && text[end] !== ' '))) continue
      let stop = end < at.length ? at[end]! : this.#page.length
      while (/[.!?。！？%)"”»]/.test(this.#page[stop] ?? '')) stop++
      return { text: tidy(this.#page.slice(at[i]!, stop)), end }
    }
    return null
  }
  #near(quote: string): string | null {
    const want = new Set(terms(quote)), figures = numbersIn(quote)
    if (want.size < 5) return null
    this.#sentences ??= units(this.#page).map((u) => ({ text: tidy(u.text), terms: new Set(terms(u.text)) })).filter((s) => s.text.length <= 700)
    let top: string | null = null, most = 0.8
    for (const s of this.#sentences) {
      let met = 0
      for (const t of want) if (s.terms.has(t)) met++
      const fit = met / want.size
      if (fit > most && figures.every((f) => numbersIn(s.text).some((n) => n.text === f.text))) { top = s.text; most = fit }
    }
    return top
  }
}

export interface Figure { text: string; value: number; scaled: boolean }
const SCALE = /^\s?(?:(thousand|tausend|mille|mil|mila)|(millions?|millionen|mio\.?|mill[oó]n(?:es)?|milion[ei]|milh(?:ão|ões)|mn)|(billions?|milliarden?|mrd\.?|milliards?|miliard[oi]|bn))(?!\p{L})/iu
/** The numbers in a text. 10,393,267 and 10.393.267 are the same, and so are 3.5 and 3,5. Marks such as [3] are no numbers. */
export function numbersIn(text: string): Figure[] {
  const plain = text.replace(/\[[\d\s,;]+\]/g, ' ').normalize('NFKC')
  return [...plain.matchAll(/\d+(?:[.,'’\u00a0\u202f ]\d{3}(?!\d))*(?:[.,]\d+)?/g)].map((m) => {
    const s = m[0], cut = /[.,](\d+)$/.exec(s), decimal = cut && cut[1]!.length !== 3
    const digits = (decimal ? s.slice(0, -cut[0].length) : s).replace(/\D/g, ''), t = `${digits.replace(/^0+(?=\d)/, '')}${decimal ? `.${cut[1]!}` : ''}`
    const scale = SCALE.exec(plain.slice(m.index + s.length, m.index + s.length + 16)), by = scale ? (scale[1] ? 1e3 : scale[2] ? 1e6 : 1e9) : 1
    return { text: t, value: Number(t) * by, scaled: by > 1 }
  })
}
/** Whether this number stands in one of these. Rounding a large number is fine, changing a year or a small one is not. */
export function known(n: Figure, all: Figure[]): boolean {
  return all.some((k) => k.text === n.text || k.value === n.value || ((n.scaled || (n.value >= 10_000 && k.value >= 10_000)) && k.value > 0 && Math.abs(n.value - k.value) / k.value <= 0.015))
}

export interface Unit { text: string; line: number; /** What stands in front of the line, such as "- ". */ mark: string }
const MARK = /^\s*(?:[-*•]\s+|\d{1,2}[.)]\s+)/
/** A text as sentences. Marks such as [1] stay with the sentence before them. */
export function units(text: string): Unit[] {
  const out: Unit[] = []
  text.split('\n').forEach((raw, line) => {
    const mark = MARK.exec(raw)?.[0] ?? '', rest = raw.slice(mark.length)
    let from = 0
    const end = (to: number): void => { const s = rest.slice(from, to).trim(); if (s) out.push({ text: s, line, mark: from === 0 ? mark.trimStart() : '' }); from = to }
    if (!rest.trimStart().startsWith('|')) for (const m of rest.matchAll(/([.!?]+["”»')\]]*|[。！？]+[」』]?)((?:\s*\[[\d\s,;]+\])*)(\s+|$)|[。！？]+[」』]?((?:\s*\[[\d\s,;]+\])*)/gu)) {
      const stop = m.index + m[0].length, next = rest.slice(stop, stop + 1), before = /[\p{L}\p{M}]*$/u.exec(rest.slice(from, m.index))?.[0] ?? ''
      // "Dr. Smith" and "z. B." are not the end of a sentence.
      if (!/[。！？]/.test(m[0]) && !m[2] && ((before.length > 0 && before.length <= 2 && m[1] === '.') || /\p{Ll}/u.test(next))) continue
      end(stop)
    }
    end(rest.length)
  })
  return out
}
/** Puts sentences back together, without lines that became empty. */
export function joined(list: Unit[]): string {
  const lines = new Map<number, Unit[]>()
  for (const u of list) lines.set(u.line, [...(lines.get(u.line) ?? []), u])
  let out = '', last = -1, listed = false
  for (const [line, all] of [...lines].sort(([a], [b]) => a - b)) {
    const mark = all.find((u) => u.mark)?.mark ?? '', item = !!mark
    out += `${last < 0 ? '' : item && listed ? '\n' : '\n\n'}${mark}${all.map((u) => u.text).join(' ')}`
    last = line; listed = item
  }
  return out
}

/** Every way a model writes a mark, as [1][2]. */
export const marked = (text: string): string => text.replace(/【/g, '[').replace(/】/g, ']').replace(/\[\s{0,3}(?:notes?|sources?|nr\.?|no\.?|n)?\s{0,3}#?\s{0,3}(\d{1,4}(?:\s{0,3}(?:[,;]|and|und|et|y|e)\s{0,3}(?:notes?\s{0,3})?\d{1,4}){0,30})\s{0,3}\]/gi, (_, all: string) => (all.match(/\d+/g) ?? []).map((n) => `[${n}]`).join(''))
export const citesIn = (text: string): number[] => [...new Set([...text.matchAll(/\[(\d{1,4})\]/g)].map((m) => Number(m[1])))]
export const uncited = (text: string): string => text.replace(/\s*\[\d{1,4}\]/g, '')
/** Words a report may hold, without anything that opens or loads something. */
export const harmless = (text: string): string => text.replace(/!\[([^\[\]]{0,300})\]\([^)]{0,2000}\)/g, '$1').replace(/\[([^\[\]]{0,300})\]\((?:[^()]|\([^()]{0,300}\)){0,2000}\)/g, '$1').replace(/<\/?[a-z][^<>]{0,500}>/gi, '').replace(/\bhttps?:\/\/\S+/gi, '').replace(/[ \t]{2,}/g, ' ')

/** How much two texts say the same, from 0 to 1. */
export function alike(a: string, b: string): number { const x = new Set(wanted(a)), y = new Set(wanted(b)); let met = 0; for (const t of x) if (y.has(t)) met++; return met / Math.max(1, x.size + y.size - met) }
/** Whether a sentence shares at least some words with what it stands on. */
export function touches(sentence: string, ground: string): boolean { const s = wanted(uncited(sentence)), g = new Set(terms(ground)), met = s.filter((t) => g.has(t)).length; return s.length < 4 || met >= Math.max(1, Math.ceil(s.length * 0.15)) }

/** About how many tokens a text takes. Languages without spaces take about one for each sign. */
export function tokensOf(text: string): number { let n = 0; for (const c of text) n += c.charCodeAt(0) < 0x250 ? 0.3 : DENSE.test(c) ? 1 : 0.55; return Math.ceil(n) }
/** As much of a list as fits into this room. */
export function fits(list: string[], tokens: number): string[] { const out: string[] = []; let left = tokens; for (const s of list) { left -= tokensOf(s) + 1; if (left < 0) break; out.push(s) } return out }
