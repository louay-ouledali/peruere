import { readFileSync } from 'node:fs'
import * as ort from 'onnxruntime-node'
import type { SpeakerFiles } from '../speaker.ts'
import { NameEar, type NameFiles } from './name.ts'
import { Sounds } from './sounds.ts'
import { whisper } from './spectrum.ts'
import { widen } from './widen.ts'

/**
 * What the service asks, and what comes back. Sound goes as base64 of 16 bit numbers.
 * The package calculates without a pause, so this program is deaf until a piece is done. That's why the voice and the ear run as two of these, and why the service sends the pieces one by one.
 */
export type Ask = { id: number } & ({ do: 'voice'; files: SpeakerFiles; threads: number } | { do: 'ears'; files: SpeakerFiles } | { do: 'split'; text: string } | { do: 'say'; piece: string; speed: number } | { do: 'hear'; sound: string; fresh: boolean } | { do: 'over'; sound: string } | { do: 'name'; files: NameFiles; phrases: string[] } | { do: 'called'; sound: string })
export type Reply = { id: number; pieces?: string[]; sound?: string; chances?: number[]; heard?: boolean; problem?: string }

/** The voice was made for at most 510 sounds at once. A piece can't be stopped halfway, so it stays short: at most 10 seconds of speech, 3 to calculate. */
const MOST = 180
const VOICE = 256, RATE = 24_000
/** The ear wants 512 new numbers, and the 64 before them. */
const NEW = 512, OLD = 64

let model: ort.InferenceSession, ears: ort.InferenceSession, turn: ort.InferenceSession | null = null, name: NameEar, sounds: Sounds, letters: Record<string, number>, voice: Float32Array
let state = new Float32Array(2 * 128), last = new Float32Array(OLD), rest = new Int16Array(0)

const options = { executionProviders: ['cpu'], logSeverityLevel: 3 } as const
const small = (file: string, threads = 1): Promise<ort.InferenceSession> => ort.InferenceSession.create(file, { ...options, intraOpNumThreads: threads, interOpNumThreads: 1 })
/** So much of what was said tells whether it was the end. */
const TURN_S = 8
async function startEars(files: SpeakerFiles): Promise<void> {
  ears = await small(files.ears)
  if (!files.turn) return
  turn = await small(files.turn, 2)
  await over(new Int16Array(16_000)) // the first time takes longer
}
async function over(sound: Int16Array): Promise<number> {
  if (!turn) return 1
  const { logits } = await turn.run({ input_features: new ort.Tensor('float32', whisper(sound, TURN_S), [1, 80, TURN_S * 100]) })
  return (logits!.data as Float32Array)[0]!
}
async function startName(files: NameFiles, phrases: string[]): Promise<void> {
  const known = new Map(readFileSync(files.sounds, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { const [sound, n] = l.split(/\s+/); return [sound!, Number(n)] })), numbersOf = phrases.map((p) => p.split(' ').map((s) => { const n = known.get(s); if (n === undefined) throw new Error('The app doesn\'t know how this phrase sounds.'); return n }))
  name = new NameEar(ort, [await small(files.encoder), await small(files.decoder), await small(files.joiner)], numbersOf, { boost: 1.5, sure: 0.2, skip: -2.5 })
}
async function startVoice(files: SpeakerFiles, threads: number): Promise<void> {
  const json = (f: string): unknown => JSON.parse(readFileSync(f, 'utf8'))
  model = await ort.InferenceSession.create(widen(readFileSync(files.model)), { ...options, intraOpNumThreads: threads })
  letters = (json(files.letters) as { model: { vocab: Record<string, number> } }).model.vocab
  sounds = new Sounds({ checked: json(files.words[0]) as never, larger: json(files.words[1]) as never }, files.british)
  voice = new Float32Array(new Uint8Array(readFileSync(files.voice)).buffer)
  // The first sentence takes longer, so nobody should have to wait for it.
  await speak('hˈI.', 1)
}

/** Pieces that are short enough, cut at a pause if there is one, else between words. */
function pieces(all: string): string[] {
  const out: string[] = []
  while (all.length > MOST) {
    const head = all.slice(0, MOST), pause = Math.max(...['. ', '! ', '? ', '; ', ': ', ', '].map((p) => head.lastIndexOf(p))), at = pause > MOST / 4 ? pause + 1 : head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : MOST
    out.push(all.slice(0, at)); all = all.slice(at).trim()
  }
  return all ? [...out, all] : out
}
async function speak(piece: string, speed: number): Promise<Float32Array> {
  const ids = [...piece].map((c) => letters[c]).filter((n) => n !== undefined), style = Math.min(ids.length, voice.length / VOICE - 1) * VOICE
  const out = await model.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0].map(BigInt)), [1, ids.length + 2]),
    style: new ort.Tensor('float32', voice.slice(style, style + VOICE), [1, VOICE]), speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
  })
  return out[model.outputNames[0]!]!.data as Float32Array
}
const broken = (sound: Float32Array): boolean => sound.some((x) => !Number.isFinite(x))

async function say(piece: string, speed: number): Promise<Int16Array> {
  let sound = await speak(piece, speed)
  // It shouldn't happen any more. Another length helped in every case that was seen.
  if (broken(sound)) sound = await speak(`${piece} `, speed)
  if (broken(sound)) throw new Error('The voice could not say this sentence.')
  return trim(sound)
}
/** Takes away the silence around, but leaves a breath behind. */
function trim(sound: Float32Array): Int16Array {
  const loud = (x: number): boolean => Math.abs(x) > 0.01
  let from = sound.findIndex(loud), to = sound.findLastIndex(loud)
  if (from < 0) return new Int16Array(0)
  from = Math.max(0, from - RATE * 0.03); to = Math.min(sound.length, to + RATE * 0.16)
  const out = new Int16Array(Math.round(to - from)), edge = RATE * 0.01
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, sound[Math.round(from) + i] ?? 0)) * 32_767 * Math.min(1, i / edge, (out.length - i) / edge)
  return out
}

async function hear(sound: Int16Array, fresh: boolean): Promise<number[]> {
  if (fresh) { state = new Float32Array(2 * 128); last = new Float32Array(OLD); rest = new Int16Array(0) }
  const all = new Int16Array(rest.length + sound.length), chances: number[] = []
  all.set(rest); all.set(sound, rest.length)
  let at = 0
  for (; at + NEW <= all.length; at += NEW) {
    const input = new Float32Array(OLD + NEW)
    input.set(last)
    for (let i = 0; i < NEW; i++) input[OLD + i] = all[at + i]! / 32_768
    last = input.slice(NEW)
    const out = await ears.run({ input: new ort.Tensor('float32', input, [1, OLD + NEW]), state: new ort.Tensor('float32', state, [2, 1, 128]), sr: new ort.Tensor('int64', BigInt64Array.of(16_000n), []) })
    state = Float32Array.from(out.stateN!.data as Float32Array)
    chances.push((out.output!.data as Float32Array)[0]!)
  }
  rest = all.slice(at)
  return chances
}

const numbers = (text: string): Int16Array => new Int16Array(new Uint8Array(Buffer.from(text, 'base64')).buffer)
async function answer(ask: Ask): Promise<Omit<Reply, 'id'>> {
  switch (ask.do) {
    case 'voice': await startVoice(ask.files, ask.threads); return {}
    case 'ears': await startEars(ask.files); return {}
    case 'split': return { pieces: pieces(sounds.of(ask.text)).filter((p) => /\p{L}/u.test(p)) }
    case 'say': return { sound: Buffer.from((await say(ask.piece, ask.speed)).buffer).toString('base64') }
    case 'hear': return { chances: await hear(numbers(ask.sound), ask.fresh) }
    case 'over': return { chances: [await over(numbers(ask.sound))] }
    case 'name': await startName(ask.files, ask.phrases); return {}
    case 'called': return { heard: await name.hear(numbers(ask.sound)) }
  }
}
let line: Promise<unknown> = Promise.resolve()
process.on('message', (ask: Ask) => {
  line = line.then(() => answer(ask)).then((r) => process.send?.({ id: ask.id, ...r } satisfies Reply), (e: unknown) => process.send?.({ id: ask.id, problem: e instanceof Error ? e.message : String(e) } satisfies Reply))
})
process.on('disconnect', () => process.exit(0))
