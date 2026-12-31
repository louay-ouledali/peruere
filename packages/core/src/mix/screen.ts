import { fold } from '../sessions/search.ts'

/** Stands where something was taken out because it stood word for word in a file, a page or an output. */
export const CUT = '[left out]'
/** So many words in a row that also stand in a file are a quote. Signs of Chinese and Japanese say less each, so it takes more of them. */
const ROW = 4, SIGNS = 8
interface Word { text: string; from: number; to: number; sign: boolean }

function* wordsOf(text: string): Generator<Word> {
  for (const m of text.matchAll(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]|[\p{L}\p{N}\p{M}]+/gu)) {
    const sign = /^[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(m[0])
    // A word like 大A切 would hide its signs in one piece, so letters end where signs begin.
    if (!sign) { let at = m.index; for (const part of m[0].split(/([\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af])/)) { if (part) yield { text: fold(part), from: at, to: at + part.length, sign: /^[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(part) }; at += part.length } } else yield { text: m[0], from: m.index, to: m.index + m[0].length, sign }
  }
}
/** A number, a code or a long word that nobody writes by chance. */
const rare = (w: string): boolean => (/\d/.test(w) && (/\p{L}/u.test(w) ? w.length >= 5 : w.length >= 4)) || w.length >= 24
/** Addresses and codes with signs in them, which fall apart into harmless words. */
const CODES = /[\w.+-]+@[\w-]+\.[\w.-]+|\b[\p{L}\p{N}]+(?:[-_.:/][\p{L}\p{N}]+)*\b/gu
const joined = (t: string): boolean => /@/.test(t) || (/\d/.test(t) && /[-_:/]/.test(t) && t.length >= 6)

class Known {
  rows = new Set<string>()
  words = new Set<string>()
  codes = new Set<string>()
  /** Whole short lines, such as a name in a list. */
  lines = new Set<string>()
  add(text: string): void {
    const all = [...wordsOf(text)]
    for (const [i, w] of all.entries()) { this.words.add(w.text); const n = w.sign ? SIGNS : ROW; if (i + n <= all.length) this.rows.add(all.slice(i, i + n).map((x) => x.text).join(' ')) }
    for (const [c] of text.matchAll(CODES)) if (joined(c)) this.codes.add(fold(c))
    // Line numbers of read_file are no part of the file.
    for (const line of text.split(/\r?\n|\t|,|;|\|/)) { const w = [...wordsOf(line)]; if (w.length >= 2 && w.length < ROW && /\d|\p{Lu}/u.test(line)) this.lines.add(w.map((x) => x.text).join(' ')) }
  }
}

/** Knows what must not leave this computer, and takes it out of texts that do. What the user or the strong model wrote may pass: they know it already. */
export class Screen {
  #kept = new Known()
  #free = new Known()
  /** Names of files. They may pass. */
  #names = new Set<string>()
  /** Something from a file, a page or an output. */
  keep(text: string): void { this.#kept.add(text) }
  /** Something that has been outside already, or comes from the user. */
  free(text: string): void { this.#free.add(text) }
  name(path: string): void { for (const w of wordsOf(path)) this.#names.add(w.text); for (const [c] of path.matchAll(CODES)) this.#names.add(fold(c)) }

  clean(text: string): string {
    const all = [...wordsOf(text)], out: [number, number][] = [], kept = this.#kept, free = this.#free
    const row = (i: number, n: number): string => all.slice(i, i + n).map((x) => x.text).join(' ')
    const named = (i: number, n: number): boolean => all.slice(i, i + n).every((x) => this.#names.has(x.text))
    for (const [i, w] of all.entries()) {
      const n = w.sign ? SIGNS : ROW
      if (i + n <= all.length && kept.rows.has(row(i, n)) && !free.rows.has(row(i, n)) && !named(i, n)) out.push([w.from, all[i + n - 1]!.to])
      if (rare(w.text) && kept.words.has(w.text) && !free.words.has(w.text) && !this.#names.has(w.text)) out.push([w.from, w.to])
      for (let k = 2; k < ROW && i + k <= all.length; k++) if (kept.lines.has(row(i, k)) && !free.lines.has(row(i, k)) && !named(i, k) && !free.rows.has(row(i, ROW)) && /\d|\p{Lu}/u.test(text.slice(w.from, all[i + k - 1]!.to))) out.push([w.from, all[i + k - 1]!.to])
    }
    for (const m of text.matchAll(CODES)) if (joined(m[0]) && kept.codes.has(fold(m[0])) && !free.codes.has(fold(m[0])) && !this.#names.has(fold(m[0]))) out.push([m.index, m.index + m[0].length])
    if (!out.length) return text
    out.sort((a, b) => a[0] - b[0])
    let done = '', at = 0
    for (const [from, to] of out) { if (from > at || !done) done += `${text.slice(at, Math.max(at, from))}${CUT}`; at = Math.max(at, to) }
    return (done + text.slice(at)).replaceAll(new RegExp(`(\\[left out\\][\\s,.;:"'\`]*){2,}`, 'g'), `${CUT} `)
  }
}
