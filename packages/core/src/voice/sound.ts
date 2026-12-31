/** Sound as the speech models want it: one channel, 16,000 numbers of 16 bits per second. */
export const RATE = 16_000
/** 20 ms, the length in which loudness is measured. */
const STEP = RATE / 50
/** A digital silence floor, below the level of a quiet microphone. */
const QUIET = 12
const PADDING = RATE * 0.3

export function wav(sound: Int16Array): Buffer {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + sound.byteLength, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34)
  head.write('data', 36); head.writeUInt32LE(sound.byteLength, 40)
  return Buffer.concat([head, Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength)])
}
function loudness(sound: Int16Array, from: number): number {
  let sum = 0
  const end = Math.min(sound.length, from + STEP)
  for (let i = from; i < end; i++) sum += sound[i]! ** 2
  return Math.sqrt(sum / Math.max(1, end - from))
}
/** True when nobody spoke. A speech model makes words up when it hears nothing, so it never gets such a piece. */
export function silent(sound: Int16Array): boolean {
  let loud = 0
  for (let i = 0; i < sound.length; i += STEP) if (loudness(sound, i) > QUIET && ++loud >= 3) return false
  return true
}

/** Raise quiet speech once, after segmentation, without clipping or changing the relative level of words. */
export function level(sound: Int16Array): Int16Array {
  const active: number[] = []
  let peak = 0
  for (const sample of sound) peak = Math.max(peak, Math.abs(sample))
  for (let at = 0; at < sound.length; at += STEP) {
    const rms = loudness(sound, at)
    if (rms > QUIET) active.push(rms)
  }
  if (!active.length) return sound
  active.sort((a, b) => a - b)
  const gain = Math.min(8, 3200 / active[Math.floor(active.length * 0.8)]!, 30_000 / peak)
  return gain === 1 ? sound : sound.map((sample) => Math.round(sample * gain))
}

/** Collects connected speech. At the length limit both pieces get audio around the boundary. */
export class Pieces {
  #parts: Int16Array[] = []
  #length = 0
  #least: number
  #most: number
  constructor(leastSeconds = 25, mostSeconds = 40) {
    this.#most = Math.max(2 * PADDING + STEP, Math.floor(mostSeconds * RATE))
    this.#least = Math.max(PADDING + STEP, Math.min(leastSeconds * RATE, this.#most - PADDING))
  }

  add(sound: Int16Array): Int16Array[] {
    this.#parts.push(sound)
    this.#length += sound.length
    const ready: Int16Array[] = []
    while (this.#length >= this.#most) {
      const all = this.rest()
      const at = this.#breath(all)
      ready.push(all.slice(0, at + PADDING))
      this.#parts = [all.slice(at - PADDING)]
      this.#length = all.length - at + PADDING
    }
    return ready
  }
  /** What is left at the end. */
  rest(): Int16Array {
    const all = new Int16Array(this.#length)
    let at = 0
    for (const p of this.#parts) { all.set(p, at); at += p.length }
    this.#parts = []
    this.#length = 0
    return all
  }
  /** Prefer a breath long enough to keep 300 ms on both sides. During continuous speech
   * the overlap gives the recognizer both sides of any word that crosses the boundary. */
  #breath(all: Int16Array): number {
    const start = Math.max(this.#least - PADDING, STEP)
    const wide = 2 * PADDING / STEP
    const loud: number[] = []
    for (let i = start; i + STEP <= this.#most; i += STEP) loud.push(loudness(all, i))
    let best = this.#most - PADDING
    let least = Infinity
    let sum = loud.slice(0, wide - 1).reduce((a, b) => a + b, 0)
    for (let i = 0; i + wide <= loud.length; i++) {
      sum += loud[i + wide - 1]!
      if (sum <= least) { least = sum; best = start + i * STEP + PADDING }
      sum -= loud[i]!
    }
    return best
  }
}
