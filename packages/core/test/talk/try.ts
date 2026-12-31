/** One real talk with the real voice and the real ear, in real time. The speech model and the engine are stand-ins. `node packages/core/test/talk/try.ts <folder with the voice files>` */
import { join } from 'node:path'
import { VoiceProgram } from '../../src/talk/speaker/index.ts'
import type { Speaker } from '../../src/talk/speaker.ts'
import { stage } from './stage.ts'

const V = process.argv[2]!, real = new VoiceProgram(), FILES = { model: join(V, 'kokoro-82m/model_fp16.onnx'), voice: join(V, 'kokoro-82m/af_heart.bin'), letters: join(V, 'kokoro-82m/tokenizer.json'), words: [join(V, 'misaki/us_gold.json'), join(V, 'misaki/us_silver.json')] as [string, string], ears: join(V, 'silero/silero_vad_16k_op15.onnx') }
const speaker: Speaker = { start: () => real.start(FILES), say: (...a) => real.say(...a), hear: (...a) => real.hear(...a), stop: () => real.stop() }
const s = stage({ speaker }), wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms)), t0 = performance.now(), log = (...a: unknown[]): void => console.log(`${((performance.now() - t0) / 1_000).toFixed(2)} s`, ...a)
let end = 0
// A window that plays at the speed of the sound.
let until = 0
const gone = new Set<number>()
s.service.onPush((topic, data) => {
  if (topic === 'talk.quiet') { for (let n = 0; n <= (data as { upTo: number }).upTo; n++) gone.add(n); until = 0; log('quiet') }
  if (topic === 'talk.heard') log('heard', data)
  if (topic === 'talk.over') log('OVER', data)
  if (topic !== 'talk.piece') return
  const p = data as { n: number; sound: string; text: string }, ms = (p.sound.length * 0.75) / 48
  until = Math.max(performance.now(), until) + ms
  log(`piece ${p.n}`, `${(ms / 1_000).toFixed(1)} s`, JSON.stringify(p.text), end ? `${Math.round(performance.now() - end)} ms after the last word` : ''); end = 0
  setTimeout(() => { if (!gone.has(p.n)) try { s.service.talk.played({ id: 't', n: p.n }) } catch { /* over */ } }, until - performance.now())
})
/** The person is the same voice, as a microphone would hear it. */
const low = (v: Int16Array): Int16Array => Int16Array.from({ length: Math.floor((v.length * 2) / 3) }, (_, i) => v[Math.floor(i * 1.5)]!)
let mic: Int16Array = new Int16Array(0), at = 0
try {
  await real.start(FILES); log('voice and ear are ready')
  const one = low(await real.say('What should I cook tonight? I have some leeks.', 1)), two = low(await real.say('Wait, I would rather have something with rice.', 1))
  const trim = (v: Int16Array): Int16Array => { let n = v.length; while (n && Math.abs(v[n - 1]!) < 400) n--; return v.slice(0, n) }
  await s.start(); log('listening')
  const feed = setInterval(() => { try { const part = new Int16Array(1_024); if (at < mic.length) { part.set(mic.subarray(at, at + 1_024)); at += 1_024; if (at >= mic.length) end = performance.now() } s.service.talk.sound({ id: 't', sound: Buffer.from(part.buffer).toString('base64') }) } catch { /* over */ } }, 64)
  const say = (v: Int16Array): void => { mic = trim(v); at = 0 }
  s.words.push('do ["How about a leek soup, with potatoes and a little cream? It takes about 30 minutes. Wash the leeks first, because sand hides between the leaves."]', 'do ["Then make a leek risotto. It needs 300 g of rice."]')
  await wait(500); say(one)
  await s.until(() => s.pieces.length > 0); await wait(3_000); log('cutting in'); say(two)
  await s.until(() => s.pieces.some((p) => p.text.includes('risotto'))); await s.until(() => s.state() === 'listening')
  clearInterval(feed); log('what the model remembers', s.events().filter((e) => e.type === 'answer.heard'))
} finally { await s.close() }
