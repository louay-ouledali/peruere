import { plainTools } from '@app/shared'
import { sayFormulas } from './formula.ts'

/** One thing the voice says. `end`: how much of the written answer is told when it was heard to its end. */
export interface Line { text: string; end: number }

export const CODE = 'I put the code in the chat.', TABLE = 'I put a table in the chat.', DRAWING = 'I put a drawing in the chat.', FORMULA = 'The formula stands in the chat.'
/** The first piece may be this many words, so the voice starts soon. */
const FIRST = 8
/** A second one that is longer than this is parted once more. The first one is over before a long one is ready, and on a slow computer that is a hole. */
const SECOND = 16
/** Nobody breathes later than this. A piece that is being made can't be stopped, so a longer one would also delay the next answer after a cut. */
const LONGEST = 200
/** The first piece ends in front of one of these, if it can. */
const JOINS = new Set('and but or so because that which who when while if as to in on at of for from with by than then where after before until'.split(' '))
const ABBREVIATED = /(?:^|[\s("'])(?:e\.g|i\.e|etc|vs|mr|mrs|ms|dr|prof|st|jr|sr|approx|[A-Z])\.$|^\s*\d+\.$/i
const words = (s: string): number => s.split(/\s+/).filter(Boolean).length

/** Turns an answer into sentences for the voice while it is still being written. Code, tables, pictures and addresses are never read out. */
export class Aloud {
  #raw = ''
  #at = 0
  #said = 0
  #inLine = false
  #skip: RegExp | null = null
  #told = new Set<string>()
  #last: Line | null = null
  #out: Line[] = []

  get written(): string { return this.#raw }
  add(more: string): Line[] { this.#raw += more; return this.#take(false) }
  /** The text is complete. What is left is said too. */
  finish(): Line[] { return this.#take(true) }
  /** Another text of the same answer begins. What was said once is not said again. */
  next(): void { this.#raw = ''; this.#at = 0; this.#inLine = false; this.#skip = null; this.#last = null }

  #take(all: boolean): Line[] {
    this.#out = []
    while (this.#at < this.#raw.length && this.#step(this.#raw.slice(this.#at), all)) { /* one more */ }
    return this.#out
  }
  /** Goes over what isn't read out. It counts as told together with the line before it. */
  #pass(length: number): true { this.#at += length; if (this.#last) this.#last.end = this.#at; return true }
  #say(text: string): void {
    this.#last = { text, end: this.#at }
    this.#out.push(this.#last)
    this.#said++
  }
  /** Says once where something is that isn't read out. */
  #notice(length: number, text: string): true { if (this.#told.has(text)) return this.#pass(length); this.#told.add(text); this.#at += length; this.#say(text); return true }

  /** False when more has to be written first. */
  #step(rest: string, all: boolean): boolean {
    if (this.#skip) {
      const end = this.#skip.exec(all ? `${rest}\n` : rest)
      if (!end) return all && this.#pass(rest.length)
      this.#skip = null
      return this.#pass(Math.min(rest.length, end.index + end[0].length))
    }
    const at = rest.indexOf('\n'), whole = at >= 0 || all, line = at >= 0 ? rest.slice(0, at) : rest, length = line.length + (at >= 0 ? 1 : 0)
    if (!this.#inLine) {
      if (!line.trim()) return whole && this.#pass(length)
      // A line that starts like this may still become code, a table or a list.
      if (!whole && /^\s*(?:`{1,2}|`{3,}.*|~{1,2}|~{3,}.*|\|.*|<[^>]*|[#>*+\-_=\s]+|\d{1,3}[.)]?\s*|[-*+]\s+\[[^\]]*\]?\s*)$/.test(line)) return false
      const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
      if (fence) { this.#skip = new RegExp(`(?:^|\\n)[ \\t>]*${fence[0]}{${fence.length},}[ \\t]*\\n`); return this.#notice(length, /mermaid/i.test(line) ? DRAWING : CODE) }
      // A formula with a line of its own is one to look at.
      if (!whole && /^\s*(?:\$\$?|\\\[?)$/.test(line)) return false
      const formula = /^\s*(\$\$|\\\[)/.exec(line)
      if (formula) { if (!whole) return false; const end = formula[1] === '$$' ? '$$' : '\\]'; if (!line.slice(formula[0].length).includes(end)) this.#skip = end === '$$' ? /\$\$/ : /\\\]/; return this.#notice(length, FORMULA) }
      const thought = /^\s*<(think|thinking|reasoning)>/i.exec(line)
      if (thought) { this.#skip = new RegExp(`</${thought[1]}>`, 'i'); return this.#pass(thought[0].length) }
      if (/^\s*\|/.test(line) || (whole && /\S\s+\|\s+\S/.test(line))) return this.#notice(length, TABLE)
      if (whole && /^\s*(?:[-*_=:]\s*){3,}$/.test(line)) return this.#pass(length)
      this.#at += /^\s*(?:>\s?)*\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,3}[.)]\s+)?/.exec(line)![0].length
      this.#inLine = true
      return true
    }
    const cut = this.#cut(line)
    if (cut < 0 && !whole) return false
    const text = clean(cut < 0 ? line : line.slice(0, cut))
    this.#at += cut < 0 ? length : cut
    if (cut < 0) this.#inLine = false
    if (/[\p{L}\p{N}]/u.test(text)) this.#say(/[.!?…,;:]["'”’)]*$/.test(text) ? text.replace(/:$/, '.') : cut < 0 ? `${text}.` : text)
    else this.#pass(0)
    return true
  }
  /** Where the next piece of this line ends, or -1 when that can't be known yet. */
  #cut(line: string): number {
    let end = -1
    for (const m of line.matchAll(/[.!?…]+["'”’)\]*_]*(?=\s)|[。！？]/g)) {
      const head = line.slice(0, m.index + m[0].length)
      if (!inside(head) && !ABBREVIATED.test(head)) { end = head.length; break }
    }
    if (end > 0 && end <= LONGEST && words(line.slice(0, end)) <= (this.#said ? this.#said > 1 ? Infinity : SECOND : FIRST)) return end
    if (this.#said === 1) {
      const all = [...line.matchAll(/\S+(?=\s)/g)]
      if (all.length > SECOND) for (let k = SECOND - 2; k >= 5; k--) {
        const last = all[k - 1]!, head = line.slice(0, last.index + last[0].length)
        if ((/[,;:]$/.test(head) || (k >= 7 && JOINS.has(all[k]![0].toLowerCase()))) && !inside(head)) return head.length
      }
    }
    if (!this.#said) {
      for (const m of line.matchAll(/[,;:](?=\s)|\s[–—](?=\s)/g)) { const head = line.slice(0, m.index + m[0].length), n = words(head); if (n > FIRST + 4) break; if (n >= 3 && !inside(head)) return head.length }
      // A few words more are better than half a sentence.
      if (end > 0 && words(line.slice(0, end)) <= FIRST + 4) return end
      const all = [...line.matchAll(/\S+(?=\s)/g)]
      if (all.length > FIRST) {
        let n = FIRST
        for (let k = FIRST; k >= 5; k--) if (JOINS.has(all[k]![0].toLowerCase())) { n = k; break }
        for (; n < all.length; n++) { const last = all[n - 1]!, head = line.slice(0, last.index + last[0].length); if (!inside(head)) return head.length }
      }
    }
    if (line.length <= LONGEST) return end
    const head = line.slice(0, LONGEST), pause = Math.max(...[...head.matchAll(/[,;:](?=\s)/g)].map((m) => m.index + 1), 0)
    return pause > LONGEST * 0.4 ? pause : Math.max(head.lastIndexOf(' '), 0) || LONGEST
  }
}

/** In the middle of a link or of code, where no sentence ends. */
const inside = (head: string): boolean => (head.match(/`/g)?.length ?? 0) % 2 === 1 || head.lastIndexOf('[') > head.lastIndexOf(']') || /\]\([^)]*$/.test(head)

/** Plain words, without the signs of the written form. */
export function clean(s: string): string {
  return plainTools(sayFormulas(s)).replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<(?:https?:\/\/|www\.)[^>]*>|(?:https?:\/\/|\bwww\.)[^\s<>"')\]]*[^\s<>"')\].,;:!?]/gi, 'the link in the chat')
    .replace(/\[\^?\d+(?:\s*,\s*\d+)*\]/g, '').replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/`+/g, '').replace(/\*+|~~/g, '').replace(/(^|[\s("'])_+(?=\S)|(?<=\S)_+(?=$|[\s.,;:!?)"'])/g, '$1').replace(/\\([()[\]*_#`])/g, '$1')
    .replace(/[\p{Extended_Pictographic}\u{fe0f}\u{200d}\p{C}]/gu, ' ').replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim()
}
