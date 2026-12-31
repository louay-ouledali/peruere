import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VOICE_LANGUAGES, type VoiceStatus } from '@app/shared'
import { officialHost } from '../../src/store/downloads.ts'
import { Voice, type VoiceOptions, type Write } from '../../src/voice/index.ts'
import { voiceModels, type VoiceSpec } from '../../src/voice/models.ts'
import { cut, instructions, rewrite, tidy } from '../../src/voice/rewrite.ts'
import { Pieces, RATE, silent, wav } from '../../src/voice/sound.ts'
import { SpeechLanguage, speechArgs } from '../../src/voice/speech.ts'
import { localServer, until } from '../store/local-server.ts'

const FAKE = path.join(import.meta.dirname, 'fake-speech.mjs')
let base: string, server: Awaited<ReturnType<typeof localServer>>, open: Voice[], told: VoiceStatus[]
beforeEach(async () => {
  base = mkdtempSync(path.join(tmpdir(), 'voice-')); server = await localServer(); open = []; told = []
  delete process.env.FAKE_SPEECH
  writeFileSync(path.join(base, 'engine.exe'), '')
})
afterEach(async () => { await Promise.all(open.map((v) => v.close())); await server.close(); delete process.env.FAKE_SPEECH; rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

const spec = (id: string): VoiceSpec => ({ ...voiceModels()[0]!, id, name: id, files: [server.add(`${id}.gguf`, Buffer.from(`weights ${id}`)), server.add(`mmproj-${id}.gguf`, Buffer.from(`ears ${id}`))] })
let specs: VoiceSpec[] = []
const make = (more: Partial<VoiceOptions> = {}): Voice => {
  specs = [spec('small'), spec('large')]
  const v = new Voice({
    folder: path.join(base, 'app'), modelsFolder: () => path.join(base, 'models'), engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder: base, program: 'engine.exe' }], getEngine: async () => {},
    write: () => async (_, text) => text.toUpperCase(), onChange: (s) => told.push(s), models: () => specs, downloads: { allowed: server.allowed, freeSpace: async () => 1e12, retryMs: [5] },
    command: (_, args) => ({ program: process.execPath, args: [FAKE, ...args] }), ...more,
  })
  open.push(v)
  return v
}
const stateOf = (v: Voice, id: string): string => v.status().models.find((m) => m.id === id)!.state
const withModel = async (more: Partial<VoiceOptions> = {}): Promise<Voice> => { const v = make(more); await v.download('small'); await until(() => stateOf(v, 'small') === 'ready'); return v }

/** A tone with a pause wherever asked, in seconds. */
const tone = (seconds: number, pauses: [number, number][] = []): Int16Array => Int16Array.from({ length: seconds * RATE }, (_, i) => (pauses.some(([a, b]) => i >= a * RATE && i < b * RATE) ? (i % 7) - 3 : Math.round(8_000 * Math.sin((i / RATE) * 2 * Math.PI * 220))))
const base64 = (s: Int16Array): string => Buffer.from(s.buffer, s.byteOffset, s.byteLength).toString('base64')
const say = (v: Voice, id: string, sound: Int16Array, step = 0.5): void => { for (let i = 0; i < sound.length; i += step * RATE) v.sound(id, base64(sound.slice(i, i + step * RATE))) }

describe('sound', () => {
  it('keeps both sides of long recording boundaries and loses nothing', () => {
    const all = tone(100, [[31, 31.6], [66, 66.6]])
    const p = new Pieces()
    const pieces = [...Array.from({ length: 200 }, (_, i) => p.add(all.slice(i * 8_000, (i + 1) * 8_000))).flat(), p.rest()]
    expect(pieces).toHaveLength(3)
    expect(pieces[0]!.length / RATE).toBeCloseTo(31.6, 1)
    expect(pieces.every((piece) => piece.length <= RATE * 40)).toBe(true)
    expect(silent(pieces[0]!.slice(-1_600))).toBe(true)
    expect(Buffer.concat(pieces.map((x, i) => Buffer.from((i ? x.slice(RATE * 0.6) : x).buffer))).equals(Buffer.from(all.buffer))).toBe(true)
  })
  it('knows a quiet room from speech, and one click from a word', () => {
    expect(silent(new Int16Array(0))).toBe(true)
    expect(silent(tone(3, [[0, 3]]))).toBe(true)
    expect(silent(tone(3, [[0.04, 3]]))).toBe(true)
    expect(silent(tone(3, [[0, 2.5]]))).toBe(false)
  })
  it('writes the head of a sound file as the format wants it', () => {
    const f = wav(Int16Array.of(1, -1))
    expect([f.length, f.toString('latin1', 0, 4), f.readUInt32LE(4), f.readUInt32LE(24), f.readUInt32LE(28), f.readUInt32LE(40), f.readInt16LE(46)]).toEqual([48, 'RIFF', 40, 16_000, 32_000, 4, -1])
  })
})

describe('listening', () => {
  it('locks Auto only after two substantial matches and keeps explicit language', () => {
    const auto = new SpeechLanguage('auto'), explicit = new SpeechLanguage('en')
    const substantial = 'Would you open the side menu for me?'
    auto.heard('German', tone(1), substantial)
    auto.heard('English', tone(5), substantial)
    expect(auto.value).toBe('auto')
    auto.heard('English', tone(5), substantial)
    auto.heard('German', tone(5), substantial)
    explicit.heard('German', tone(5), substantial)
    expect(auto.value).toBe('english')
    expect(explicit.value).toBe('en')
  })
  it('comes back with the words of all pieces, in order', async () => {
    const v = await withModel()
    v.set({ language: 'fr', words: 'Yapper, Louvain' })
    v.start('r')
    say(v, 'r', tone(50, [[30, 31]]))
    expect((await v.finish('r')).text).toBe('[1: 31.0 s, fr, Yapper, Louvain] [2: 19.6 s, fr, Yapper, Louvain]')
    // Automatic language and no words: both are left out of the request.
    v.set({ language: 'auto', words: ' ' })
    v.start('s'); say(v, 's', tone(1))
    expect((await v.finish('s')).text).toBe('[3: 1.0 s, auto, no words]')
  })
  it('tells a live talk which names to expect, after the words of the user', async () => {
    const v = await withModel(), signal = new AbortController().signal
    const one = v.lend(['Claude', 'Gemma 4']); await one.start(); expect(await one.words(tone(1), signal)).toBe('[1: 1.0 s, en, Claude, Gemma 4]'); one.end()
    v.set({ words: 'Louvain ' }); const two = v.lend(['Claude']); expect(await two.words(tone(1), signal)).toBe('[2: 1.0 s, en, Louvain, Claude]'); two.end()
  })
  it('gives nothing back when nobody spoke, and takes odd pieces of data', async () => {
    const v = await withModel()
    v.start('r')
    say(v, 'r', tone(2, [[0, 2]]))
    v.sound('r', 'AAA='); v.sound('r', ''); v.sound('r', '%%%')
    expect(await v.finish('r')).toEqual({ text: '' })
    await expect(v.finish('r')).rejects.toThrow(/recording is over/)
    expect(() => v.sound('r', '')).toThrow(/recording is over/)
  })
  it('takes the language in front of the words away', async () => {
    process.env.FAKE_SPEECH = 'named'
    const v = await withModel()
    v.start('r'); say(v, 'r', tone(1))
    expect((await v.finish('r')).text).toBe('Hello there.')
  })
  it.each([['no-memory', /did not fit in memory/], ['old', /too old/], ['crash', /stopped/]])('says what went wrong: %s', async (mode, why) => {
    process.env.FAKE_SPEECH = mode
    const v = await withModel()
    v.start('r'); say(v, 'r', tone(1))
    await expect(v.finish('r')).rejects.toThrow(why)
    // The next try starts from the beginning.
    process.env.FAKE_SPEECH = 'ok'
    if (mode === 'old') await v.close()
    v.start('s'); say(v, 's', tone(1))
    expect((await v.finish('s')).text).toMatch(/1\.0 s/)
  })
  it('stops while the model is writing, and can start again', async () => {
    process.env.FAKE_SPEECH = 'slow'
    const v = await withModel()
    v.start('r'); say(v, 'r', tone(1))
    expect(() => v.start('other')).toThrow(/already a recording/)
    const end = v.finish('r')
    end.catch(() => {})
    await new Promise((r) => setTimeout(r, 400))
    v.stop('r')
    await expect(end).rejects.toThrow('Stopped.')
    v.start('s')
    v.stop('s')
  })
  it('has a longest recording', async () => {
    const v = await withModel()
    v.start('r')
    const minute = base64(new Int16Array(60 * RATE))
    for (let i = 0; i < 30; i++) v.sound('r', minute)
    expect(() => v.sound('r', minute)).toThrow(/30 minutes/)
    expect(await v.finish('r')).toEqual({ text: '' })
  })
  it('gives the memory back after a while', async () => {
    const v = await withModel({ idleMs: 60 })
    v.start('r'); say(v, 'r', tone(1))
    expect((await v.finish('r')).text).toMatch(/^\[1:/)
    await new Promise((r) => setTimeout(r, 500))
    v.start('s'); say(v, 's', tone(1))
    // The count starts again, so it is a new program.
    expect((await v.finish('s')).text).toMatch(/^\[1:/)
  })
  it('loads the model again after a long silence', async () => {
    const v = await withModel({ idleMs: 60 })
    v.start('r')
    await new Promise((r) => setTimeout(r, 700))
    say(v, 'r', tone(1))
    expect((await v.finish('r')).text).toMatch(/1\.0 s/)
  })
  it('leaves the card alone unless asked', () => {
    const plan = { engine: { id: 'e', engine: 'llama.cpp', version: '', backend: 'cuda' as const, folder: '', program: '' }, files: ['w', 'm'] as [string, string], bytes: 1 }
    const processor = speechArgs({ ...plan, where: 'processor' }, 1).join(' ')
    expect(processor).toContain('-ngl 0 --device none --no-mmproj-offload')
    expect(processor).toContain('--host 127.0.0.1')
    expect(speechArgs({ ...plan, where: 'card' }, 1).join(' ')).toMatch(/-ngl 99$/)
  })
})

describe('models and settings', () => {
  it('downloads, chooses what arrived, keeps it after a restart, and deletes only its own files', async () => {
    const v = make()
    expect(() => v.start('r')).toThrow(/Download a speech model first/)
    await v.download('large')
    await until(() => stateOf(v, 'large') === 'ready')
    expect(v.status().settings.model).toBe('large')
    expect(told.at(-1)!.models[1]).toMatchObject({ state: 'ready', arrived: 0 })
    await expect(v.download('large')).rejects.toThrow(/already/)
    await v.close()
    const again = make()
    expect(stateOf(again, 'large')).toBe('ready')
    writeFileSync(path.join(base, 'models', 'large', 'mine.txt'), 'x')
    await again.remove('large')
    expect(readdirSync(path.join(base, 'models', 'large'))).toEqual(['mine.txt'])
    expect(stateOf(again, 'large')).toBe('missing')
  })
  it('never deletes files that were there before', async () => {
    const v = make()
    mkdirSync(path.join(base, 'models', 'small'), { recursive: true })
    for (const f of specs[0]!.files) writeFileSync(path.join(base, 'models', 'small', f.name), server.files.get(`/${f.name}`)!)
    await v.download('small')
    await until(() => stateOf(v, 'small') === 'ready')
    await v.remove('small')
    expect(readdirSync(path.join(base, 'models', 'small'))).toHaveLength(2)
  })
  it('refuses a file with a wrong sum', async () => {
    const v = make()
    server.files.set('/small.gguf', Buffer.from('weights smalX'))
    await v.download('small')
    await until(() => stateOf(v, 'small') === 'failed')
    expect(v.status().models[0]!.error).toBeTruthy()
    await v.remove('small')
    expect(stateOf(v, 'small')).toBe('missing')
    expect(existsSync(path.join(base, 'models', 'small', 'small.gguf'))).toBe(false)
  })
  it('fetches the engine too when there is none', async () => {
    let asked = 0
    const v = make({ engines: () => [], getEngine: async () => { asked++ } })
    await v.download('small')
    await until(() => stateOf(v, 'small') === 'ready')
    expect([asked, v.status().engine]).toEqual([1, false])
    expect(() => v.start('r')).toThrow(/No engine/)
  })
  it('keeps the settings, refuses what it doesn\'t know, and survives a damaged file', async () => {
    const v = make()
    v.set({ language: 'ar', microphone: 'mic', where: 'card' })
    expect(() => v.set({ language: 'xx' })).toThrow(/language/)
    expect(() => v.set({ language: 'constructor' })).toThrow(/language/)
    expect(() => v.set({ model: 'xx' })).toThrow(/not in the list/)
    expect(make().status().settings).toEqual({ model: 'small', language: 'ar', microphone: 'mic', where: 'card', words: '', sounds: true })
    writeFileSync(path.join(base, 'app', 'voice.json'), '{"settings": 3, "installed": [null, {"id": 4}]}')
    expect(make().status().settings.language).toBe('en')
  })
  it('names only complete, official files', () => {
    for (const m of voiceModels()) for (const f of m.files) { expect(officialHost(new URL(f.url)), f.name).toBe(true); expect(f.sha256).toMatch(/^[0-9a-f]{64}$/); expect(f.url).toMatch(/\/resolve\/[0-9a-f]{40}\//) }
    expect(Object.keys(VOICE_LANGUAGES)).toHaveLength(30)
  })
})

describe('rewriting', () => {
  const never = new AbortController().signal
  it('sends the right instructions, and gives a long text back whole', async () => {
    const seen: string[] = []
    const echo: Write = async (system, text) => { expect(system).toBe(instructions('clean')); seen.push(text); return text }
    const long = `${Array.from({ length: 300 }, (_, i) => `This is sentence ${i}.`).join(' ')}\n\nThe last words.`
    expect(await rewrite('clean', long, echo, never)).toBe(long)
    expect(seen.length).toBeGreaterThan(1)
    expect(seen.every((s) => s.length <= 3_500 && /[.]$/.test(s))).toBe(true)
  })
  it('cuts text without spaces or sentences, and never through a sign', () => {
    for (const t of ['x'.repeat(9_000), '🙂'.repeat(4_001), `a${'🙂'.repeat(4_001)}`, 'word '.repeat(2_000).trim(), '字。'.repeat(3_000)]) {
      const pieces = cut(t)
      expect(pieces.map((p) => p.text + p.gap).join('')).toBe(t)
      expect(pieces.every((p) => p.text.length <= 3_500 && p.text.isWellFormed())).toBe(true)
    }
    expect(cut('  ')).toEqual([])
  })
  it('takes thoughts and added quotes away, and leaves the quotes of the text', () => {
    expect(tidy('<think>hm</think>\n"Hello."', 'hello')).toBe('Hello.')
    expect(tidy('<think>never ends', 'hello')).toBe('')
    expect(tidy('"Yes" and "no"', 'yes and no')).toBe('"Yes" and "no"')
    expect(tidy('"Hello."', '"hello"')).toBe('"Hello."')
  })
  it('keeps a piece the model lost, but says so when there is no prompt at all', async () => {
    expect(await rewrite('clean', 'um hello', async () => ' ', never)).toBe('um hello')
    await expect(rewrite('prompt', 'um hello', async () => '', never)).rejects.toThrow(/unchanged/)
  })
  it('uses the model of the session, and can be stopped', async () => {
    const asked: string[] = []
    const v = make({ write: (id) => (_, text, signal) => { asked.push(id); return text === 'wait' ? new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason as Error))) : Promise.resolve(text.toUpperCase()) } })
    expect(await v.rewrite({ id: 'a', sessionId: 's1', way: 'prompt', text: 'make tea' })).toEqual({ text: 'MAKE TEA' })
    const waiting = v.rewrite({ id: 'b', sessionId: 's2', way: 'clean', text: 'wait' })
    waiting.catch(() => {})
    await new Promise((r) => setTimeout(r, 10))
    v.stop('b')
    await expect(waiting).rejects.toThrow('Stopped.')
    expect(asked).toEqual(['s1', 's2'])
  })
})
it('writes no sound to the disk', async () => {
  const v = await withModel()
  v.start('r'); say(v, 'r', tone(1)); await v.finish('r')
  expect(readdirSync(path.join(base, 'app')).sort()).toEqual(['downloads.json', 'voice.json'])
  expect(readFileSync(path.join(base, 'app', 'voice.json'), 'utf8').length).toBeLessThan(600)
})
