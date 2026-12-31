import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BRAND } from '@app/shared'
import { saysEnd, saysOff } from '../../src/talk/bye.ts'
import { ENDED, HERE, OFF, WAITS } from '../../src/talk/index.ts'
import { NAME, partAllowed, TURN } from '../../src/talk/parts.ts'
import { NameProgram, VoiceProgram } from '../../src/talk/speaker/index.ts'
import { kaldi, whisper } from '../../src/talk/speaker/spectrum.ts'
import { PHRASE, soundsOf } from '../../src/talk/wake.ts'
import { needsOwner } from '../../src/phone/allowed.ts'
import { WebSocket } from 'ws'
import { PROTOCOL, serve } from '../../src/server/server.ts'
import { stage, type Stage } from './stage.ts'

let s: Stage | null = null
afterEach(async () => { await s?.close(); s = null })
const over = (): string | undefined => (s!.pushes.find(([t]) => t === 'talk.over')?.[1] as { why: string } | undefined)?.why
const asked = (): string[] => s!.events().flatMap((e) => (e.type === 'message.user' ? [e.text] : [])), called = (): unknown[] => s!.pushes.filter(([t]) => t === 'talk.called').map(([, d]) => d)
const sound = (loud: number): string => Buffer.from(new Int16Array(1_024).fill(loud).buffer).toString('base64')

describe('how a phrase sounds', () => {
  const words = 'HELLO HH AH0 L OW1\nHEY HH EY1\nHEYDAY HH EY1 D EY2\nMARCUS M AA1 R K AH0 S\nOKAY OW2 K EY1\n'
  it('knows the name in the ways people say it', () => { const all = soundsOf(null, ''); expect(all).toContain('HH EY1 P EH1 R W EH2 R'); expect(all.every((w) => w.startsWith('HH EY1 P '))).toBe(true); expect(new Set(all).size).toBe(all.length); expect(PHRASE).toBe(`Hey ${BRAND.name}`) })
  it('finds whole words only, and takes the name of the app inside a phrase', () => {
    expect(soundsOf('Hello, Marcus!', words)).toEqual(['HH AH0 L OW1 M AA1 R K AH0 S']); expect(soundsOf('hey marcus', words)).toEqual(['HH EY1 M AA1 R K AH0 S'])
    expect(soundsOf(`Okay ${BRAND.name}`, words)).toContain('OW2 K EY1 P EH1 R W EH2 R')
  })
  it('refuses what can\'t work, in a sentence', () => { expect(() => soundsOf('Hey', words)).toThrow(/too short/); expect(() => soundsOf('okay hey', words)).toThrow(/too short/); expect(() => soundsOf('hey xqzt', words)).toThrow(/“xqzt”/); expect(() => soundsOf('?!', words)).toThrow(/two or three words/); expect(() => soundsOf('hey hey hey hey hey hey', words)).toThrow(/too long/) })
})

describe('the end of a sentence, by ear', () => {
  it('waits when it doesn\'t sound finished, and makes one message of both halves', async () => {
    s = stage({ extras: true, limits: { half: 1_500 } }); s.speaker.done = [0.1, 0.95]; await s.start(); s.say('I was thinking'); await new Promise((r) => setTimeout(r, 150)); expect(asked()).toEqual([])
    s.say('that we could go to Rome'); await s.until(() => asked().length === 1); expect(asked()).toEqual(['I was thinking that we could go to Rome'])
  })
  it('answers after the wait when nothing more comes, and at once when it sounds finished', async () => {
    s = stage({ extras: true, limits: { half: 250 } }); s.speaker.done = [0.1, 0.95]; await s.start(); const t = Date.now(); s.say('I was thinking'); await s.until(() => asked().length === 1); expect(Date.now() - t).toBeGreaterThanOrEqual(230)
  })
  it('never waits after one word, without the file, or when the ear has a fault', async () => {
    s = stage({ extras: true, limits: { half: 20_000 } }); s.speaker.done = [0.1]; await s.start(); s.say('Yes'); await s.until(() => asked().length === 1); await s.close()
    s = stage({ limits: { half: 20_000 } }); s.speaker.done = [0.1]; await s.start(); s.say('That is all I know'); await s.until(() => asked().length === 1); expect(s.speaker.asked).toBe(0); await s.close()
    s = stage({ extras: true, limits: { half: 20_000 } }); s.speaker.done = ['fault']; await s.start(); s.say('That is all I know'); await s.until(() => asked().length === 1); expect(s.speaker.asked).toBe(1)
  })
})

describe('waiting for the name', () => {
  it('is off until somebody turns it on, and needs its files', async () => {
    s = stage(); expect(s.service.talk.status()).toMatchObject({ phrase: PHRASE, settings: { byName: false, phrase: null }, name: { state: 'missing' }, turn: { state: 'missing' } })
    await expect(s.service.talk.wake.start({ id: 'w' })).rejects.toThrow(/not turned on/); s.service.talk.set({ byName: true }); await expect(s.service.talk.wake.start({ id: 'w' })).rejects.toThrow(/Download/); expect(s.listener.starts).toEqual([])
  })
  it('tells the window once when it hears the name, and forgets the rest', async () => {
    s = stage({ extras: true }); s.service.talk.set({ byName: true }); const { wake } = s.service.talk; await wake.start({ id: 'w' }); expect(wake.on).toBe(true); expect(s.listener.starts).toHaveLength(1)
    for (let i = 0; i < 5; i++) wake.sound({ id: 'w', sound: sound(10) }); await new Promise((r) => setTimeout(r, 20)); expect(called()).toEqual([]); expect(() => wake.sound({ id: 'other', sound: sound(10) })).toThrow(/any more/)
    wake.sound({ id: 'w', sound: sound(9_000) }); wake.sound({ id: 'w', sound: sound(9_000) }); await s.until(() => called().length === 1); await new Promise((r) => setTimeout(r, 20)); expect(called()).toEqual([{ id: 'w' }]); expect([wake.on, s.listener.up]).toEqual([false, false])
    // Nothing of it reaches a chat or the speech model.
    expect([asked(), s.heard.length]).toEqual([[], 0])
  })
  it('says why when it stops by itself', async () => { s = stage({ extras: true }); s.service.talk.set({ byName: true }); await s.service.talk.wake.start({ id: 'w' }); s.listener.broken = true; s.service.talk.wake.sound({ id: 'w', sound: sound(10) }); await s.until(() => called().length === 1); expect(called()).toEqual([{ id: 'w', problem: 'It broke.' }]); expect(s.service.talk.wake.on).toBe(false) })
  it('rests while a talk goes on, and when it is turned off', async () => {
    s = stage({ extras: true }); s.service.talk.set({ byName: true }); const { wake } = s.service.talk; await wake.start({ id: 'w' }); await s.start(); expect([wake.on, s.listener.up]).toEqual([false, false]); await expect(wake.start({ id: 'x' })).rejects.toThrow(/going on/)
    s.service.talk.end({ id: 't' }); await wake.start({ id: 'x' }); s.service.talk.set({ byName: false }); await s.until(() => !s!.listener.up); expect(wake.on).toBe(false)
  })
  it('answers its name aloud, and only then', async () => {
    s = stage({ extras: true }); s.service.talk.set({ byName: true }); await s.service.talk.start({ id: 't', sessionId: s.session, called: true }); await s.until(() => s!.speaker.said.length === 1); expect(s.speaker.said).toEqual([HERE]); expect(asked()).toEqual([]); await s.close()
    s = stage({ extras: true }); await s.start(); await new Promise((r) => setTimeout(r, 40)); expect(s.speaker.said).toEqual([])
  })
  it('goes back to waiting after "stop listening", and stays off after "turn off the microphone"', async () => {
    s = stage({ extras: true }); s.auto = true; s.service.talk.set({ byName: true }); await s.start(); s.say('Stop listening.'); await s.until(over); expect(over()).toBe(WAITS(PHRASE)); expect(s.service.talk.status().settings.byName).toBe(true); await s.close()
    s = stage({ extras: true }); s.auto = true; s.service.talk.set({ byName: true }); await s.start(); s.say('Please turn off the microphone.'); await s.until(over); expect(over()).toBe(OFF); expect(s.service.talk.status().settings.byName).toBe(false); await s.close()
    s = stage(); s.auto = true; await s.start(); s.say('Turn off the microphone.'); await s.until(over); expect(over()).toBe(ENDED)
  })
  it('knows the two apart, and every way to turn off the microphone is an end too', () => {
    for (const t of ['turn off the microphone', 'Okay, mute your mic please.', 'Stop listening, turn the mic off.', 'Mach das Mikrofon aus', 'coupe le micro']) expect([saysEnd(t), saysOff(t)], t).toEqual([true, true])
    for (const t of ['stop listening', 'goodbye', 'close the live chat']) expect([saysEnd(t), saysOff(t)], t).toEqual([true, false])
    expect(saysOff('How do I turn off the microphone in Windows?')).toBe(false)
  })
  it('takes a phrase of one\'s own only when it can be heard', async () => { s = stage({ extras: true }); expect(() => s!.service.talk.set({ phrase: 'hey' })).toThrow(/too short/); expect(s.service.talk.set({ phrase: 'Hello Marcus' })).toMatchObject({ phrase: 'Hello Marcus' }); s.service.talk.set({ byName: true }); await s.service.talk.wake.start({ id: 'w' }); expect(s.listener.starts).toEqual([['HH AH0 L OW1 M AA1 R K AH0 S']]); expect(s.service.talk.set({ phrase: null }).phrase).toBe(PHRASE) })
  it('reaches only the window that waits, and ends when that window is gone', async () => {
    s = stage({ extras: true }); s.service.talk.set({ byName: true }); const { wake } = s.service.talk, server = await serve(s.service), got: Record<string, string[]> = { one: [], two: [] }
    const line = async (who: string): Promise<{ ask: (method: string, params: unknown) => Promise<void>; ws: WebSocket }> => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, [PROTOCOL, `key.${server.key}`]), open = new Map<number, () => void>(); let n = 0
      ws.on('message', (raw) => { const f = JSON.parse(String(raw)) as { id?: number; topic?: string }; if (f.id !== undefined) open.get(f.id)?.(); else if (f.topic?.startsWith('talk.')) got[who]!.push(f.topic) })
      await new Promise((r) => { ws.once('open', r) })
      return { ws, ask: (method, params) => new Promise((r) => { open.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })) }) }
    }
    try {
      const one = await line('one'), two = await line('two'); await two.ask('talk.status', null)
      await one.ask('talk.wait', { id: 'w' }); expect(wake.on).toBe(true); await one.ask('talk.wait.sound', { id: 'w', sound: sound(9_000) }); await s.until(() => got.one!.length === 1); await two.ask('talk.status', null); expect(got).toEqual({ one: ['talk.called'], two: [] })
      await one.ask('talk.wait', { id: 'x' }); two.ws.close(); await new Promise((r) => setTimeout(r, 30)); expect(wake.on).toBe(true); one.ws.close(); await s.until(() => !wake.on && !s!.listener.up)
    } finally { await server.close() }
  })
  it('is never started from a phone', () => { for (const m of ['talk.wait', 'talk.wait.sound', 'talk.wait.end']) expect(needsOwner(m, {}), m).toBe(true) })
})

describe('the files on top', () => {
  it('come from fixed places and can be checked', () => { for (const f of [...TURN.files, ...NAME.files]) { expect(partAllowed(new URL(f.url)), f.url).toBe(true); expect(f.url).toMatch(/\/resolve\/[0-9a-f]{40}\//); expect(f.sha256).toMatch(/^[0-9a-f]{64}$/) } expect(NAME.files.map((f) => f.name)).toEqual(['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt', 'en.phone']) })
})
describe('sound as pitches', () => {
  const tone = (hz: number, n: number): Float32Array => Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / 16_000)), top = (row: Float32Array): number => row.indexOf(Math.max(...row))
  it('puts a tone where it belongs, in both ways', () => {
    const at = [200, 1_000, 4_000].map((hz) => { const out = new Float32Array(80); kaldi(tone(hz, 400), 0, out, 0); return top(out) }); expect(at[0]).toBeLessThan(at[1]!); expect(at[1]).toBeLessThan(at[2]!)
    // On this scale 1,000 Hz is 1,000 of 2,840 steps, and the rows go from 32 to 2,787.
    expect(Math.abs(at[1]! - (80 * (1_000 - 32)) / (2_787 - 32))).toBeLessThan(1.5)
    const w = whisper(Int16Array.from(tone(1_000, 16_000), (v) => v * 32_767), 8), column = (c: number): Float32Array => Float32Array.from({ length: 80 }, (_, b) => w[b * 800 + c]!)
    // What is missing at the beginning is silence, and the sound stands at the end.
    expect(w.length).toBe(64_000); expect(Math.max(...column(100))).toBeLessThan(Math.max(...column(750)) - 1); expect(top(column(750))).toBeGreaterThan(20); expect(top(column(750))).toBeLessThan(32); expect(w.every(Number.isFinite)).toBe(true)
  })
})

/** With the real files, on a computer that has them. */
const AT = path.resolve(import.meta.dirname, '../../../../../step0/talk-models'), K = path.join(AT, 'kws', 'sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20'), VOICES = path.resolve(import.meta.dirname, '../../../../../voices')
const wav = (f: string): Int16Array => { const b = readFileSync(f); let at = 12; while (b.toString('latin1', at, at + 4) !== 'data') at += 8 + b.readUInt32LE(at + 4); return new Int16Array(new Uint8Array(b.subarray(at + 8, at + 8 + b.readUInt32LE(at + 4))).buffer) }
describe.skipIf(!existsSync(K) || !existsSync(path.join(VOICES, 'silero')))('with the real files', () => {
  it('hears a phrase where it is said, and in no other recording', async () => {
    const p = new NameProgram(), files = { encoder: path.join(K, 'encoder-epoch-13-avg-2-chunk-16-left-64.onnx'), decoder: path.join(K, 'decoder-epoch-13-avg-2-chunk-16-left-64.onnx'), joiner: path.join(K, 'joiner-epoch-13-avg-2-chunk-16-left-64.onnx'), sounds: path.join(K, 'tokens.txt') }
    const words = readFileSync(path.join(K, 'en.phone'), 'utf8').replace(/\r\n/g, '\n'), hits: string[] = []
    try {
      await expect(p.start({ ...files, encoder: path.join(K, 'nothing.onnx') }, soundsOf(null, ''))).rejects.toThrow(/missing/)
      await p.start(files, soundsOf('Lovely child', words))
      for (const f of ['en_0', 'en_1', 'zh_0']) { const x = wav(path.join(K, 'test_wavs', `${f}.wav`)); for (let i = 0; i < x.length; i += 4_096) if (await p.hear(x.slice(i, i + 4_096))) hits.push(`${f} ${Math.floor(i / 16_000)}`) }
      // The same sentence with a phrase that leaves out what is said in the middle: that is another word.
      const again = soundsOf('Lovely child', words).map((w) => w.replace(' L IY0', '')); expect(again[0]).not.toBe(soundsOf('Lovely child', words)[0]); await p.start(files, again)
      const x = wav(path.join(K, 'test_wavs', 'en_1.wav')); for (let i = 0; i < x.length; i += 4_096) if (await p.hear(x.slice(i, i + 4_096))) hits.push('skipped')
    } finally { await p.stop() }
    expect(hits).toEqual(['en_1 6'])
  }, 60_000)
  it('hears whether somebody is finished', async () => {
    const find = (dir: string, name: string): string => path.join(VOICES, dir, name), own = [find('kokoro-82m', 'model_fp16.onnx'), find('kokoro-82m', 'af_heart.bin'), find('kokoro-82m', 'tokenizer.json'), find('misaki', 'us_gold.json'), find('misaki', 'us_silver.json'), find('silero', 'silero_vad_16k_op15.onnx')]
    if (!own.every((f) => existsSync(f))) return
    const v = new VoiceProgram(), [model, voice, letters, gold, silver, ears] = own as [string, string, string, string, string, string], x = wav(path.join(K, 'test_wavs', 'en_0.wav'))
    try { await v.start({ model, voice, letters, words: [gold, silver], ears, turn: path.join(AT, 'smart-turn', 'smart-turn-v3.2-cpu.onnx') }); expect(await v.over(x)).toBeGreaterThan(0.8); expect(await v.over(x.slice(0, Math.floor(x.length * 0.45)))).toBeLessThan(0.2) } finally { await v.stop() }
  }, 90_000)
})
