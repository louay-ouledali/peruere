import type * as Ort from 'onnxruntime-node'
import { kaldi } from './spectrum.ts'

/** The files that notice a name, and the list of its sounds. */
export interface NameFiles { encoder: string; decoder: string; joiner: string; sounds: string }
/** What the model takes at once, and how far it goes on: 45 windows, then 32 further, which is 320 ms. */
const TAKES = 45, GOES = 32, BANDS = 80, STEP = 160, LONG = 400
/** So many readings are followed at once. */
const PATHS = 4
const RESTART: readonly number[] = [-1, 0]
/** The first sound in the list is silence, the third one that it doesn't know. */
const UNKNOWN = 2

interface Path { /** The last sounds, for the next guess. */ said: readonly number[]; /** How likely the whole reading is, in logarithms. */ sum: number; /** What of a phrase was heard so far. */ heard: string; /** How sure it was of each of these. */ sure: number[]; /** What it cost to hear nothing after each of these, in logarithms. Much, when something else was said there. */ passed: number[]; quiet: number }

/** Notices a phrase in sound that never ends. It knows sounds only, so it can't tell what else was said, and any phrase works without teaching. */
export class NameEar {
  #ort: typeof Ort
  #models: [encoder: Ort.InferenceSession, decoder: Ort.InferenceSession, joiner: Ort.InferenceSession]
  /** Every beginning of every phrase, and whether it is a whole one. */
  #begins = new Map<string, boolean>()
  #o: { boost: number; sure: number; skip: number }
  #memory: Record<string, Ort.Tensor> = {}
  /** Kept back, so the first window lies in the middle of what was there. */
  #sound = new Float32Array(0)
  #windows: Float32Array[] = []
  #paths: Path[] = []

  /** `phrases`: numbers of sounds. `sure`: how sure it has to be on average, 0 to 1. `boost`: how much a sound that fits is preferred. `skip`: how unlikely the silence between its sounds may be, in logarithms. */
  constructor(ort: typeof Ort, models: [Ort.InferenceSession, Ort.InferenceSession, Ort.InferenceSession], phrases: readonly (readonly number[])[], o: { boost?: number; sure?: number; skip?: number } = {}) {
    this.#ort = ort; this.#models = models; this.#o = { boost: o.boost ?? 1, sure: o.sure ?? 0.25, skip: o.skip ?? -Infinity }
    for (const p of phrases) p.forEach((_, i) => { const k = p.slice(0, i + 1).join(' '); this.#begins.set(k, this.#begins.get(k) === true || i === p.length - 1) })
    this.fresh()
  }
  /** Forgets everything. */
  fresh(): void {
    const encoder = this.#models[0]
    this.#memory = Object.fromEntries(encoder.inputMetadata.filter((m) => m.name !== 'x').map((m) => {
      const { shape, type } = m as Ort.InferenceSession.TensorValueMetadata, dims = shape.map((d) => (typeof d === 'number' ? d : 1)), n = dims.reduce((a, b) => a * b, 1)
      return [m.name, type === 'int64' ? new this.#ort.Tensor('int64', new BigInt64Array(n), dims) : new this.#ort.Tensor('float32', new Float32Array(n), dims)]
    }))
    // The first window begins 120 numbers before the sound, as in the way it was taught.
    this.#sound = new Float32Array((LONG - STEP) / 2); this.#windows = []; this.#paths = [{ said: RESTART, sum: 0, heard: '', sure: [], passed: [], quiet: 0 }]
  }
  /** Whether one of the phrases was said to its end in this piece of sound or just before it. */
  async hear(sound: Int16Array): Promise<boolean> {
    const all = new Float32Array(this.#sound.length + sound.length)
    all.set(this.#sound)
    for (let i = 0; i < sound.length; i++) all[this.#sound.length + i] = sound[i]! / 32_768
    let at = 0
    for (; at + LONG <= all.length; at += STEP) { const w = new Float32Array(BANDS); kaldi(all, at, w, 0); this.#windows.push(w) }
    this.#sound = all.slice(at)
    let heard = false
    while (this.#windows.length >= TAKES) { heard = (await this.#chunk()) || heard; this.#windows.splice(0, GOES) }
    return heard
  }
  async #chunk(): Promise<boolean> {
    const { Tensor } = this.#ort, [encoder, decoder, joiner] = this.#models, x = new Float32Array(TAKES * BANDS)
    for (let i = 0; i < TAKES; i++) x.set(this.#windows[i]!, i * BANDS)
    const out = await encoder.run({ x: new Tensor('float32', x, [1, TAKES, BANDS]), ...this.#memory }), seen = out.encoder_out!, [, frames, wide] = seen.dims as [number, number, number]
    for (const name of Object.keys(this.#memory)) this.#memory[name] = out[`new_${name}`]!
    let heard = false
    for (let t = 0; t < frames; t++) {
      const n = this.#paths.length, one = (seen.data as Float32Array).subarray(t * wide, (t + 1) * wide), many = new Float32Array(n * wide)
      for (let i = 0; i < n; i++) many.set(one, i * wide)
      const { decoder_out } = await decoder.run({ y: new Tensor('int64', BigInt64Array.from(this.#paths.flatMap((p) => p.said.slice(-2)).map(BigInt)), [n, 2]) })
      const { logit } = await joiner.run({ encoder_out: new Tensor('float32', many, [n, wide]), decoder_out: decoder_out! })
      heard = this.#step(logit!.data as Float32Array, logit!.dims[1]!) || heard
    }
    return heard
  }
  /** One step of 40 ms: the best ways to go on from each reading. */
  #step(guess: Float32Array, sounds: number): boolean {
    const ways: { from: Path; sound: number; own: number; sum: number }[] = []
    this.#paths.forEach((from, i) => {
      const row = guess.subarray(i * sounds, (i + 1) * sounds), top = row.reduce((a, b) => Math.max(a, b), -Infinity), all = Math.log(row.reduce((s, v) => s + Math.exp(v - top), 0)) + top
      row.forEach((v, sound) => { const own = v - all, sum = own + from.sum; if (ways.length < PATHS || sum > ways.at(-1)!.sum) { ways.push({ from, sound, own, sum }); ways.sort((a, b) => b.sum - a.sum); ways.length = Math.min(ways.length, PATHS) } })
    })
    const next = new Map<string, Path>()
    for (const { from, sound, own, sum } of ways) {
      const p = sound === 0 || sound === UNKNOWN ? { ...from, sum, quiet: from.quiet + 1, passed: from.passed.map((v, k, all) => (k === all.length - 1 ? v + own : v)) } : this.#goOn(from, sound, own, sum), key = p.said.join(' '), same = next.get(key)
      // The same reading in two ways counts as both together.
      if (same) same.sum = Math.max(same.sum, p.sum) + Math.log1p(Math.exp(-Math.abs(same.sum - p.sum))); else next.set(key, p)
    }
    this.#paths = [...next.values()]
    const best = this.#paths.reduce((a, b) => (b.sum > a.sum ? b : a)), level = best.heard ? best.heard.split(' ').length : 0
    if (!level || !this.#begins.get(best.heard) || best.quiet <= 1 || best.sure.slice(-level).reduce((a, b) => a + b, 0) / level < this.#o.sure || best.passed.slice(-level, -1).reduce((a, b) => a + b, 0) < this.#o.skip) return false
    this.#paths = [{ said: RESTART, sum: 0, heard: '', sure: [], passed: [], quiet: 0 }]
    return true
  }
  #goOn(from: Path, sound: number, own: number, sum: number): Path {
    let heard = from.heard ? `${from.heard} ${sound}` : String(sound)
    // What doesn't go on may still be the beginning of a phrase further back.
    while (heard && !this.#begins.has(heard)) heard = heard.includes(' ') ? heard.slice(heard.indexOf(' ') + 1) : ''
    const steps = (h: string): number => (h ? h.split(' ').length : 0), more = (steps(heard) - steps(from.heard)) * this.#o.boost
    return { said: heard ? [...from.said, sound] : RESTART, sum: sum + more, heard, sure: heard ? [...from.sure, Math.exp(own)] : [], passed: heard ? [...from.passed, 0] : [], quiet: 0 }
  }
}
