/** One character cell. The second half of a wide one is empty. */
interface Row { cells: string[]; /** The text goes on in the next row, because the window was too narrow. */ on: boolean }
const CODE = /\x1b(?:\[([0-?]*)[ -/]*([@-~])|[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[0-OQ-WYZ\\`-~])/y
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}/u
/** Longer than this no code is, so it was none. */
const LONGEST = 10_000
/** The start says what it is, the end what went wrong. Rows between them are left out when there are too many. */
const HEAD = 1_000, MOST = 6_000

/**
 * Turns what a program sends to a terminal into the text a person would see there: moving lines only in their last state, no colours, rows that were only broken by the width put together again.
 * It knows what programs use when they ask something. For whole pictures, as an editor draws them, it is good enough to see what is there.
 */
export class Plain {
  readonly #columns: number
  readonly #rows: number
  #all: Row[] = [{ cells: [], on: false }]
  /** The first row of the visible part. */
  #top = 0
  #x = 0
  #y = 0
  #rest = ''
  #gone = 0
  constructor(columns: number, rows: number) { this.#columns = columns; this.#rows = rows }

  write(data: string): void {
    const text = this.#rest + data
    this.#rest = ''
    for (let i = 0; i < text.length;) {
      const c = text[i]!
      if (c === '\x1b') {
        CODE.lastIndex = i
        const m = CODE.exec(text)
        if (m) { if (m[2]) this.#code(m[2], m[1]!); i += m[0].length; continue }
        if (text.length - i < LONGEST) { this.#rest = text.slice(i); return }
        i++
        continue
      }
      const point = text.codePointAt(i)!, whole = String.fromCodePoint(point)
      // The second half of the character comes with the next piece.
      if (point >= 0xd800 && point <= 0xdbff && i === text.length - 1) { this.#rest = c; return }
      i += whole.length
      if (c === '\n') { this.#row().on = false; this.#down() } else if (c === '\r') this.#x = 0
      else if (c === '\b') this.#x = Math.max(0, this.#x - 1)
      else if (c === '\t') this.#x = Math.min(this.#columns - 1, (Math.floor(this.#x / 8) + 1) * 8)
      else if (point >= 32 && point !== 127) this.#put(whole)
    }
  }
  /** Everything so far. */
  text(): string {
    let out = ''
    for (const [i, r] of this.#all.entries()) {
      if (i === HEAD && this.#gone) out += `[${this.#gone} lines left out]\n`
      const line = Array.from(r.cells, (c) => c ?? ' ').join('')
      out += r.on ? line : `${line.trimEnd()}\n`
    }
    return out.trimEnd()
  }
  /** The words in front of the cursor, when it stands behind some. That is how a program looks that waits for an answer. */
  asks(): string | null {
    const r = this.#all[this.#top + this.#y]
    return (r && this.#x > 0 && Array.from(r.cells.slice(0, this.#x), (c) => c ?? ' ').join('').trim()) || null
  }

  #row(y = this.#y): Row {
    while (this.#all.length <= this.#top + y) this.#all.push({ cells: [], on: false })
    return this.#all[this.#top + y]!
  }
  #down(): void {
    if (this.#y < this.#rows - 1) { this.#y++; this.#row(); return }
    this.#top++
    this.#row()
    if (this.#all.length > MOST) { const n = MOST - HEAD * 2; this.#all.splice(HEAD, n); this.#top -= n; this.#gone += n }
  }
  #put(c: string): void {
    // A mark that sits on the letter before it takes no place of its own.
    if (/^(\p{M}|\u200d|\ufe0f)/u.test(c)) { const { cells } = this.#row(), at = cells[this.#x - 1] === '' ? this.#x - 2 : this.#x - 1; if (at >= 0) cells[at] = (cells[at] ?? '') + c; return }
    const wide = c.length > 1 || c.charCodeAt(0) > 0x10ff ? WIDE.test(c) : false
    if (this.#x + (wide ? 2 : 1) > this.#columns) { this.#row().on = true; this.#x = 0; this.#down() }
    const { cells } = this.#row()
    for (let i = cells.length; i < this.#x; i++) cells[i] = ' '
    cells[this.#x++] = c
    if (wide) cells[this.#x++] = ''
  }
  #code(what: string, given: string): void {
    if (/^[<=>?]/.test(given)) return
    const n = given.split(';').map((v) => Math.min(9_999, Number.parseInt(v, 10) || 0)), one = Math.max(1, n[0] ?? 1), { cells } = this.#row()
    const to = (x: number, y: number): void => { this.#x = Math.max(0, Math.min(this.#columns - 1, x)); this.#y = Math.max(0, Math.min(this.#rows - 1, y)); this.#row() }
    const wipe = (y: number, from: number, end: number): void => { const r = this.#row(y); if (end >= r.cells.length) { r.cells.length = Math.min(r.cells.length, from); r.on = false } else r.cells.fill(' ', from, end) }
    switch (what) {
      case 'A': return to(this.#x, this.#y - one)
      case 'B': return to(this.#x, this.#y + one)
      case 'C': return to(this.#x + one, this.#y)
      case 'D': return to(this.#x - one, this.#y)
      case 'E': return to(0, this.#y + one)
      case 'F': return to(0, this.#y - one)
      case 'G': return to(one - 1, this.#y)
      case 'd': return to(this.#x, one - 1)
      case 'H': case 'f': return to(Math.max(1, n[1] ?? 1) - 1, one - 1)
      case 'K': return wipe(this.#y, n[0] ? 0 : this.#x, n[0] === 1 ? this.#x + 1 : Infinity)
      case 'J':
        wipe(this.#y, n[0] ? 0 : this.#x, n[0] === 1 ? this.#x + 1 : Infinity)
        for (let y = n[0] ? 0 : this.#y + 1; y < (n[0] === 1 ? this.#y : this.#rows) && this.#top + y < this.#all.length; y++) wipe(y, 0, Infinity)
        return
      case 'P': cells.splice(this.#x, one); return
      case '@': cells.splice(this.#x, 0, ...Array<string>(Math.min(one, this.#columns)).fill(' ')); cells.length = Math.min(cells.length, this.#columns); return
      case 'X': wipe(this.#y, this.#x, this.#x + one)
    }
  }
}
