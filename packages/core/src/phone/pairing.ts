import type { AppKeys } from './proof.ts'
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'

/** Without letters and digits that look alike. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_MINUTES = 5, TRIES = 5, ANSWER_MINUTES = 2

export const digest = (text: string): Buffer => createHash('sha256').update(text).digest()
const same = (a: string, b: string): boolean => timingSafeEqual(digest(a), digest(b))
export const plain = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '')

interface Asking { id: string; token: string; name: string; number: string; until: number; answer: boolean | null; keys: AppKeys }

/**
 * How a phone gets in: the code from the screen of this computer, and then a yes on this computer.
 * A code works once, for a few minutes and a few tries in total. The tries are counted together, because one attacker can have many addresses.
 */
export class Pairing {
  #now: () => number
  #changed: () => void
  #code: { text: string; until: number; tries: number } | null = null
  #asking: Asking | null = null
  constructor(changed: () => void, now: () => number = Date.now) { this.#changed = changed; this.#now = now }

  get code(): { code: string; until: string } | null { this.#clean(); return this.#code && { code: `${this.#code.text.slice(0, 4)}-${this.#code.text.slice(4)}`, until: new Date(this.#code.until).toISOString() } }
  get asking(): { id: string; name: string; number: string } | null { this.#clean(); const a = this.#asking; return a && a.answer === null ? { id: a.id, name: a.name, number: a.number } : null }

  begin(): void {
    this.#asking = null
    this.#code = { text: Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join(''), until: this.#now() + CODE_MINUTES * 60_000, tries: TRIES }
    this.#changed()
  }
  cancel(): void { this.#code = null; this.#asking = null; this.#changed() }

  /** A phone brings a code. */
  knock(code: string, name: string, keys: AppKeys): { token: string; number: string } {
    this.#clean()
    const c = this.#code
    if (!c) throw new Error('This code no longer works. Ask for a new one on the computer.')
    if (!same(plain(code), c.text)) {
      if (--c.tries <= 0) this.#code = null
      this.#changed()
      throw new Error(this.#code ? 'This code is not right.' : 'Too many wrong codes. Ask for a new one on the computer.')
    }
    this.#code = null
    this.#asking = { id: randomUUID(), token: randomBytes(32).toString('hex'), name, number: String(randomInt(1_000, 10_000)), until: this.#now() + ANSWER_MINUTES * 60_000, answer: null, keys }
    this.#changed()
    return { token: this.#asking.token, number: this.#asking.number }
  }
  decide(id: string, yes: boolean): void {
    this.#clean()
    if (this.#asking?.id !== id || this.#asking.answer !== null) throw new Error('This phone is no longer waiting. Pair it again.')
    this.#asking.answer = yes
    this.#changed()
  }
  /** The phone asks whether it is in. A yes can be picked up once. */
  collect(token: string): 'waiting' | 'no' | { name: string; keys: AppKeys } {
    this.#clean()
    const a = this.#asking
    if (!a || !same(token, a.token)) return 'no'
    if (a.answer === null) return 'waiting'
    this.#asking = null
    return a.answer ? { name: a.name, keys: a.keys } : 'no'
  }
  #clean(): void {
    if (this.#code && this.#now() >= this.#code.until) this.#code = null
    if (this.#asking && this.#now() >= this.#asking.until) this.#asking = null
  }
}
