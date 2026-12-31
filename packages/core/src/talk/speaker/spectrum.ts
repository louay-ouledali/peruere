/** How sound becomes the picture of pitches that the small models of the talk want. Two ways of doing it, because each was taught with its own. */
const fft = (re: Float64Array, im: Float64Array): void => {
  const n = re.length
  if (n % 2) {
    const a = re.slice(), b = im.slice()
    for (let k = 0; k < n; k++) { let x = 0, y = 0; for (let t = 0; t < n; t++) { const w = (-2 * Math.PI * ((k * t) % n)) / n, c = Math.cos(w), s = Math.sin(w); x += a[t]! * c - b[t]! * s; y += a[t]! * s + b[t]! * c } re[k] = x; im[k] = y }
    return
  }
  const half = n / 2, er = new Float64Array(half), ei = new Float64Array(half), or = new Float64Array(half), oi = new Float64Array(half)
  for (let i = 0; i < half; i++) { er[i] = re[2 * i]!; ei[i] = im[2 * i]!; or[i] = re[2 * i + 1]!; oi[i] = im[2 * i + 1]! }
  fft(er, ei); fft(or, oi)
  const { cos, sin } = turns(n)
  for (let k = 0; k < half; k++) { const x = or[k]! * cos[k]! - oi[k]! * sin[k]!, y = or[k]! * sin[k]! + oi[k]! * cos[k]!; re[k] = er[k]! + x; im[k] = ei[k]! + y; re[k + half] = er[k]! - x; im[k + half] = ei[k]! - y }
}
const known = new Map<number, { cos: Float64Array; sin: Float64Array }>()
function turns(n: number): { cos: Float64Array; sin: Float64Array } {
  let t = known.get(n)
  if (!t) known.set(n, t = { cos: Float64Array.from({ length: n / 2 }, (_, k) => Math.cos((2 * Math.PI * k) / n)), sin: Float64Array.from({ length: n / 2 }, (_, k) => -Math.sin((2 * Math.PI * k) / n)) })
  return t
}
/** The strength of each pitch in one window. */
function power(window: Float64Array): Float64Array {
  const im = new Float64Array(window.length), re = window
  fft(re, im)
  return Float64Array.from({ length: window.length / 2 + 1 }, (_, k) => re[k]! ** 2 + im[k]! ** 2)
}
const RATE = 16_000, BANDS = 80
type Band = [from: number, weights: number[]]
const inBand = (p: Float64Array, [from, w]: Band): number => { let sum = 0; for (let i = 0; i < w.length; i++) sum += p[from + i]! * w[i]!; return sum }

/** The way of Kaldi, for the name: windows of 25 ms every 10 ms, a window that rises gently, pitches from 20 to 7,600 Hz. */
const LONG = 400, STEP = 160, ROOM = 512
const POVEY = Float64Array.from({ length: LONG }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (LONG - 1))) ** 0.85)
const KALDI: Band[] = (() => {
  const mel = (f: number): number => 1127 * Math.log(1 + f / 700), low = mel(20), step = (mel(RATE / 2 - 400) - low) / (BANDS + 1)
  return Array.from({ length: BANDS }, (_, b): Band => {
    const left = low + b * step, all = Array.from({ length: ROOM / 2 }, (_, k) => { const m = mel((k * RATE) / ROOM); return Math.max(0, Math.min((m - left) / step, (left + 2 * step - m) / step)) }), from = all.findIndex((w) => w > 0)
    return from < 0 ? [0, []] : [from, all.slice(from, all.findLastIndex((w) => w > 0) + 1)]
  })
})()
/** One window of 400 numbers between -1 and 1, as 80 strengths. */
export function kaldi(sound: Float32Array, at: number, out: Float32Array, to: number): void {
  const w = new Float64Array(ROOM)
  let mean = 0
  for (let i = 0; i < LONG; i++) mean += sound[at + i]! / LONG
  for (let i = LONG - 1; i >= 0; i--) w[i] = (sound[at + i]! - mean - 0.97 * (sound[at + Math.max(0, i - 1)]! - mean)) * POVEY[i]!
  const p = power(w)
  for (let b = 0; b < BANDS; b++) out[to + b] = Math.log(Math.max(1.1920929e-7, inBand(p, KALDI[b]!)))
}

/** The way of Whisper, for the end of a sentence. */
const HANN = Float64Array.from({ length: LONG }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / LONG))
const SLANEY: Band[] = (() => {
  const hz = (m: number): number => (m < 15 ? (m * 200) / 3 : 1_000 * Math.exp((Math.log(6.4) / 27) * (m - 15))), top = 15 + (Math.log(8) * 27) / Math.log(6.4), at = Array.from({ length: BANDS + 2 }, (_, i) => hz((i * top) / (BANDS + 1)))
  return Array.from({ length: BANDS }, (_, b): Band => {
    const [l, m, r] = [at[b]!, at[b + 1]!, at[b + 2]!], all = Array.from({ length: LONG / 2 + 1 }, (_, k) => { const f = (k * RATE) / LONG; return (Math.max(0, Math.min((f - l) / (m - l), (r - f) / (r - m))) * 2) / (r - l) }), from = all.findIndex((w) => w > 0)
    return from < 0 ? [0, []] : [from, all.slice(from, all.findLastIndex((w) => w > 0) + 1)]
  })
})()
/** The last `seconds` as 80 rows, 100 columns for each second. What is missing at the beginning is silence. */
export function whisper(sound: Int16Array, seconds: number): Float32Array {
  const n = seconds * RATE, x = new Float64Array(n), from = Math.max(0, sound.length - n), gap = Math.max(0, n - sound.length)
  for (let i = gap; i < n; i++) x[i] = sound[from + i - gap]! / 32_768
  let mean = 0, spread = 0
  for (const v of x) mean += v / n
  for (const v of x) spread += (v - mean) ** 2 / n
  for (let i = 0; i < n; i++) x[i] = (x[i]! - mean) / Math.sqrt(spread + 1e-7)
  const columns = n / STEP, out = new Float32Array(BANDS * columns), mirrored = (i: number): number => x[i < 0 ? -i : i >= n ? 2 * n - 2 - i : i]!
  let most = -Infinity
  for (let c = 0; c < columns; c++) {
    const p = power(Float64Array.from({ length: LONG }, (_, i) => mirrored(c * STEP - LONG / 2 + i) * HANN[i]!))
    for (let b = 0; b < BANDS; b++) { const v = Math.log10(Math.max(1e-10, inBand(p, SLANEY[b]!))); out[b * columns + c] = v; if (v > most) most = v }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i]!, most - 8) + 4) / 4
  return out
}
