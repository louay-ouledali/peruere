import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppEvent, TalkPiece, TalkState } from '@app/shared'
import { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import type { TalkLimits } from '../../src/talk/index.ts'
import { NAME, PARTS, TURN, type Pack, type PartFiles } from '../../src/talk/parts.ts'
import type { Listener } from '../../src/talk/speaker/index.ts'
import type { Speaker } from '../../src/talk/speaker.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs')
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }

/** A tone of 100 ms for each word. Loudness is the ear. */
export class Tones implements Speaker {
  up = 0; stops = 0; said: string[] = []; slow = 0; broken: string | null = null; #rest = new Int16Array(0)
  /** How finished the next turns sound, and how often it was asked. */
  done: (number | 'fault')[] = []; asked = 0
  async over(): Promise<number> { this.asked++; const n = this.done.length > 1 ? this.done.shift()! : this.done[0] ?? 1; if (n === 'fault') throw new Error('The ear stopped.'); return n }
  async start(): Promise<void> { if (this.broken === 'start') throw new Error('The voice could not start.'); this.up++ }
  async say(text: string, speed: number, signal?: AbortSignal): Promise<Int16Array> {
    if (this.slow) await new Promise((r) => setTimeout(r, this.slow))
    signal?.throwIfAborted()
    if (this.broken === 'say') throw new Error('The voice stopped.')
    this.said.push(text)
    return Int16Array.from({ length: Math.round((text.split(' ').length * 2_400) / speed) }, (_, i) => Math.round(6_000 * Math.sin(i / 9)))
  }
  async hear(sound: Int16Array, fresh?: boolean): Promise<number[]> {
    if (this.broken === 'hear') throw new Error('The ear stopped.')
    const all = Int16Array.from([...(fresh ? [] : this.#rest), ...sound]), out: number[] = []
    let at = 0
    for (; at + 512 <= all.length; at += 512) out.push(Math.max(...all.subarray(at, at + 512)) > 1_000 ? 0.95 : 0.02)
    this.#rest = all.slice(at)
    return out
  }
  async stop(): Promise<void> { this.stops++; this.up = 0 }
}

/** Something very loud is the name. */
export class Name implements Listener {
  up = false; broken = false; starts: string[][] = []
  async start(_: unknown, phrases: string[]): Promise<void> { this.starts.push(phrases); this.up = true }
  async hear(sound: Int16Array): Promise<boolean> { if (this.broken) throw new Error('It broke.'); return sound.some((v) => v > 8_000) }
  async stop(): Promise<void> { this.up = false }
}

/** The whole service with stand-ins for the voice, the speech model and the engine. */
export function stage(o: { limits?: Partial<TalkLimits>; free?: number; phones?: boolean; /** Instead of the tones. */ speaker?: Speaker; makeSpeaker?: () => Speaker; /** What hears the name and the end of a sentence is there too. */ extras?: boolean } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'talk-')), speaker = new Tones(), listener = new Name(), words: string[] = [], heard: Int16Array[] = []
  for (const f of ['engine.exe', 'model.gguf']) writeFileSync(join(folder, f), '')
  const files = PARTS.map((f) => ({ ...f, bytes: f.name.length })) as PartFiles
  mkdirSync(join(folder, 'voice files')); for (const f of files) writeFileSync(join(folder, 'voice files', f.name), 'x'.repeat(f.bytes))
  mkdirSync(join(folder, 'talk')); writeFileSync(join(folder, 'talk', 'parts.json'), JSON.stringify({ folder: join(folder, 'voice files'), own: [] }))
  const words_ = 'HELLO HH AH0 L OW1\nHEY HH EY1\nMARCUS M AA1 R K AH0 S\n', small = (p: Pack): Pack => ({ ...p, files: p.files.map((f) => ({ ...f, bytes: f.name === 'en.phone' ? words_.length : f.name.length })) }), extras = { turn: small(TURN), name: small(NAME) }
  if (o.extras) for (const p of [extras.turn, extras.name]) { mkdirSync(join(folder, p.id)); for (const f of p.files) writeFileSync(join(folder, p.id, f.name), f.name === 'en.phone' ? words_ : 'x'.repeat(f.bytes)); writeFileSync(join(folder, 'talk', `${p.lists}parts.json`), JSON.stringify({ folder: join(folder, p.id), own: [] })) }
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => [{ id: 'dense-4b', name: 'Small' }, ...(second ? [{ id: 'second', name: second }] : [])].map((m) => ({ ...m, specId: 'dense-4b', files: [{ path: join(folder, 'model.gguf'), bytes: 1, role: 'weights' as const }], bytes: 1, facts, downloaded: false, addedAt: '' })), addModels: async () => [], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null,
    engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'b1', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') }, downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  let second: string | null = null
  let expected: string[] = [], lent = 0, missing: ('speech' | 'engine')[] = [], late = 0
  const service = new Service({
    folder, version: '0', shelf, readHardware: async () => LAPTOP, engine: new Engine(folder, (_, a) => ({ program: process.execPath, args: [FAKE, ...a] }), { free: () => ({ ram: 9e9, reservable: 9e9 }) }),
    ...(o.phones ? { phones: { homes: () => [{ address: '127.0.0.1', name: 'Test', netmask: '255.0.0.0' }], port: 0 } } : {}),
    talk: {
      speaker: o.makeSpeaker ?? (() => o.speaker ?? speaker), listener: () => listener, extras, files, free: async () => ({ ram: o.free ?? 9e9, reservable: 9e9 }), limits: { every: 20, ...o.limits },
      ears: { missing: () => missing, lend: (names) => { lent++; expected = names; return { start: async () => {}, words: async (s, signal) => { heard.push(s); if (late) await new Promise((r) => setTimeout(r, late)); signal.throwIfAborted(); return words.shift() ?? '' }, end: () => { lent-- } } } },
    },
  })
  const pieces: TalkPiece[] = [], pushes: [string, unknown][] = [], states: (TalkState | null)[] = []
  let auto = false
  const session = service.sessions.create({ kind: 'chat', modelId: 'dense-4b' }).id
  const s = {
    folder, speaker, listener, service, session, words, heard, pieces, pushes, states,
    get lent() { return lent }, get expected() { return expected }, set missing(m: typeof missing) { missing = m }, set late(ms: number) { late = ms },
    /** Plays every piece at once, as a very quick window would. */
    set auto(on: boolean) { auto = on },
    /** Another model is there, and the session has it from now on. */
    other(name: string): void { second = name; service.sessions.update(session, { modelId: 'second' }) },
    ask: service.handlers,
    state: () => service.talk.status().now?.state ?? null,
    events: (): AppEvent[] => service.log.ofSession(session),
    async until(ok: () => unknown, what = ok.toString()): Promise<void> { for (const end = Date.now() + 20_000; Date.now() < end;) { if (ok()) return; await new Promise((r) => setTimeout(r, 3)) } throw new Error(`waited too long: ${what}; state ${s.state()}, said ${JSON.stringify(speaker.said)}`) },
    async start(id = 't'): Promise<void> { await service.talk.start({ id, sessionId: session }); await s.until(() => s.state() === 'listening') },
    /** `loud` ms of speech, then `quiet` ms of nothing, in pieces of 64 ms. */
    speak(loud: number, quiet = 1_000, id = 't'): void {
      const n = Math.round(((loud + quiet) * 16) / 1_024)
      for (let i = 0; i < n; i++) { const v = i * 64 < loud ? 5_000 : 0; service.talk.sound({ id, sound: Buffer.from(Int16Array.from({ length: 1_024 }, (_, k) => (k % 2 ? v : -v)).buffer).toString('base64') }) }
    },
    say(text: string, loud = 700): void { words.push(text); s.speak(loud) },
    async close(): Promise<void> { await service.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) },
  }
  service.onPush((topic, data) => {
    if (topic === 'talk') { const now = (data as { now: { state: TalkState } | null }).now?.state ?? null; if (now !== states.at(-1)) states.push(now) }
    if (!topic.startsWith('talk.') && topic !== 'app.go') return
    pushes.push([topic, data])
    if (topic === 'talk.piece') { pieces.push(data as TalkPiece); if (auto) setImmediate(() => { try { service.talk.played(data as TalkPiece) } catch { /* over */ } }) }
  })
  return s
}
export type Stage = ReturnType<typeof stage>
