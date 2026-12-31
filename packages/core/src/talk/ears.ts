import { Pieces, RATE, silent } from '../voice/sound.ts'

/** The ear says for each of these pieces of 32 ms how sure it is that somebody speaks. */
export const FRAME = 512
export const FRAME_MS = (FRAME / RATE) * 1_000
/** Above the first it is speech, below the second it is none. In between things stay as they are. */
const SPEECH = 0.5, NONE = 0.35
const frames = (ms: number): number => Math.ceil(ms / FRAME_MS)
/** So much speech in a row begins a turn. What came just before is kept, so the first word is whole. */
const START = 3, BEFORE = frames(300)
/** Give a word time to finish before checking whether the speaker is done. */
const PAUSE = frames(300)

/** Hears where a turn of the person begins, pauses and ends. */
export class Ears {
  #before: Int16Array[] = []
  #up = 0
  #quiet = 0
  /** Frames with speech in this turn. */
  voiced = 0
  open = false

  /** `begin` hands over the sound from a little earlier on. `more`: they went on after a pause. */
  add(frame: Int16Array, sure: number, patience: number): { is: 'begin'; sound: Int16Array[] } | { is: 'pause' | 'more' | 'end' } | null {
    if (!this.open) {
      this.#before.push(frame)
      if (this.#before.length > BEFORE + START) this.#before.shift()
      this.#up = sure >= SPEECH ? this.#up + 1 : 0
      if (this.#up < START) return null
      const sound = this.#before
      this.reset()
      this.open = true
      this.voiced = START
      return { is: 'begin', sound }
    }
    if (sure >= SPEECH) {
      this.voiced++
      const paused = this.#quiet >= PAUSE
      this.#quiet = 0
      return paused ? { is: 'more' } : null
    }
    if (!this.#quiet && sure >= NONE) return null
    this.#quiet++
    if (this.#quiet >= Math.max(PAUSE + 1, frames(patience))) { this.reset(); return { is: 'end' } }
    return this.#quiet === PAUSE ? { is: 'pause' } : null
  }
  get pausing(): boolean { return this.open && this.#quiet >= PAUSE }
  reset(): void { this.#before = []; this.#up = 0; this.#quiet = 0; this.voiced = 0; this.open = false }
}

/** So much of a turn is enough to hear whether it was the end. */
const LAST = frames(8_000)
export type Listen = (sound: Int16Array, signal: AbortSignal) => Promise<string>
/** Keeps the turn together through ordinary pauses. */
export class Turn {
  #pieces: Pieces
  #listen: Listen
  #stop = new AbortController()
  #done: Promise<string>[] = []
  #last: Int16Array[] = []
  /** How sure the ear was in the last pause that this was the end. */
  over: Promise<number> = Promise.resolve(1)
  constructor(listen: Listen, maxSeconds?: number) { this.#listen = listen; this.#pieces = new Pieces(25, maxSeconds) }

  add(sound: Int16Array): void {
    this.#last.push(sound)
    if (this.#last.length > LAST) this.#last.shift()
    for (const p of this.#pieces.add(sound)) this.#queue(p)
  }
  /** The end of what was said, as sound. */
  last(): Int16Array { const out = new Int16Array(this.#last.reduce((n, s) => n + s.length, 0)); let at = 0; for (const s of this.#last) { out.set(s, at); at += s.length } return out }
  #queue(sound: Int16Array): void {
    if (silent(sound)) return
    const signal = this.#stop.signal
    const words = (this.#done.at(-1) ?? Promise.resolve('')).then(() => {
      signal.throwIfAborted()
      return this.#listen(sound, signal)
    })
    words.catch(() => {}) // told at the end
    this.#done.push(words)
  }
  /** Everything that was said, as text. */
  async end(join: (pieces: string[]) => string): Promise<string> {
    this.#queue(this.#pieces.rest())
    return join((await Promise.all(this.#done)).map((w) => w.trim()).filter(Boolean))
  }
  drop(): void { this.#stop.abort(new Error('Stopped.')) }
}
