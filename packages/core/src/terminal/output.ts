const EVERY_MS = 16
/** At most this much goes to the window at once. With one piece per frame that's about 4 MB per second, which it draws without stuttering. */
const PIECE = 64_000
/** With this much waiting, the program in the terminal is made to wait too. Nothing is thrown away. */
const FULL = 512_000
export const HISTORY = 200_000

/** Gathers output that comes in floods, passes it on in steady pieces, and remembers the end of it. */
export class Output {
  private readonly send: (data: string) => void
  private readonly hold: (stop: boolean) => void
  private waiting: string[] = []
  private size = 0
  private held = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private past = ''

  constructor(send: (data: string) => void, hold: (stop: boolean) => void) { this.send = send; this.hold = hold }

  add(data: string): void {
    if (!data) return
    this.waiting.push(data)
    this.size += data.length
    if (!this.held && this.size > FULL) { this.held = true; this.hold(true) }
    this.timer ??= setTimeout(() => this.pass(), EVERY_MS)
  }

  /** What has been passed on so far. What is still waiting comes later as a normal piece, so nothing shows up twice. */
  read(): string { return cut(this.past, HISTORY) }

  /** Passes on everything that is left, at the end of a terminal. */
  finish(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    while (this.size) this.pass(true)
  }
  drop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.waiting = []
    this.size = 0
  }

  private pass(last = false): void {
    this.timer = null
    const all = this.waiting.join('')
    let end = Math.min(all.length, PIECE)
    if (end < all.length && isHigh(all.charCodeAt(end - 1))) end-- // both halves of an emoji stay together
    const piece = all.slice(0, end)
    this.waiting = end < all.length ? [all.slice(end)] : []
    this.size = all.length - end
    this.past += piece
    if (this.past.length > HISTORY * 2) this.past = cut(this.past, HISTORY)
    if (this.held && this.size < FULL / 4) { this.held = false; if (!last) this.hold(false) }
    if (this.size && !last) this.timer = setTimeout(() => this.pass(), EVERY_MS)
    this.send(piece)
  }
}

const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff

/** The end of a text, begun at a place where no colour code or character is cut in two. */
export function cut(text: string, most: number): string {
  if (text.length <= most) return text
  let start = text.length - most
  // The start of a line or of a code is always a clean place.
  const near = text.slice(start, start + 4_000)
  const line = near.indexOf('\n')
  const code = near.indexOf('\x1b')
  if (line >= 0 && (code < 0 || line < code)) return text.slice(start + line + 1)
  if (code >= 0) return text.slice(start + code)
  // Neither is near. Only a code that began just before could be cut: leave out its rest.
  const before = text.lastIndexOf('\x1b', start - 1)
  if (before >= 0 && start - before < 4_000) {
    const whole = /^\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[0-~])/.exec(text.slice(before, start + 4_000))
    if (whole) start = Math.max(start, before + whole[0].length)
  }
  return text.slice(isLow(text.charCodeAt(start)) ? start + 1 : start)
}
