import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { InstalledModel } from '@app/shared'
import { slimInstructions, slimTools } from '../../src/agent/slim.ts'
import { described } from '../../src/agent/tools.ts'
import { Engine } from '../../src/engine/engine.ts'
import { Prepared, sharedStart } from '../../src/engine/prepared.ts'
import { fit } from '../../src/tuning/tuner.ts'
import { place, type Runnable } from '../../src/tuning/place.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

let folder: string
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'prepared-')); writeFileSync(join(folder, 'engine.exe'), ''); writeFileSync(join(folder, 'm.gguf'), 'x') })
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }))

it('takes only what two requests share for certain', () => {
  expect(sharedStart([1, 2, 3, 4, 5, 8], [1, 2, 3, 4, 5, 9, 9])).toEqual([1, 2, 3])
  expect(sharedStart([1], [2])).toEqual([])
  expect(sharedStart([1, 2, 3, 4], [1, 2, 3, 4])).toEqual([1, 2])
})

describe('the folder', () => {
  it('has another name for another file, setting or text', () => {
    const p = new Prepared(join(folder, 'p')), f = [{ path: join(folder, 'm.gguf'), bytes: 1 }], one = p.name(f, ['a'], [1, 2])
    expect(one).toMatch(/^[0-9a-f]{40}\.bin$/)
    const all = [one, p.name(f, ['b'], [1, 2]), p.name(f, ['a'], [1, 3]), p.name([{ ...f[0]!, bytes: 2 }], ['a'], [1, 2])]
    utimesSync(join(folder, 'm.gguf'), new Date(0), new Date(0))
    all.push(p.name(f, ['a'], [1, 2]))
    expect(new Set(all).size).toBe(5)
  })
  it('clears away the oldest, never the newest or files of others', () => {
    const p = new Prepared(join(folder, 'p')); p.open()
    const name = (i: number) => `${String(i).padStart(40, '0')}.bin`
    for (let i = 0; i < 20; i++) { writeFileSync(join(p.folder, name(i)), 'x'); utimesSync(join(p.folder, name(i)), new Date(i * 1_000), new Date(i * 1_000)) }
    writeFileSync(join(p.folder, 'mine.txt'), 'x')
    p.used(name(0))
    const left = readdirSync(p.folder)
    expect(left).toHaveLength(13)
    expect(left).toContain(name(0)); expect(left).toContain('mine.txt'); expect(left).not.toContain(name(1))
  })
})

describe('the first request after loading', () => {
  const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs')
  const spec = CATALOG.find((m) => m.id === 'dense-4b')!
  let engine: Engine
  const model = (): InstalledModel => ({ id: 'm', specId: null, name: 'M', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts: {} as InstalledModel['facts'], downloaded: false, addedAt: '' })
  const load = async (worthMs = 0, record = false): Promise<void> => {
    engine = new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args, ...(record ? ['--record-start'] : [])] }), { worthMs, thermometer: async () => null })
    const shape = spec as Runnable, f = fit(shape, LAPTOP)
    await engine.start({ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' } as Parameters<Engine['start']>[0], { model: model(), shape, sampling: spec.sampling, hasDraftHead: false }, f, place(shape, LAPTOP, f.tuning))
  }
  const long = Array.from({ length: 400 }, (_, i) => `rule${i}`).join(' ')
  const say = (system = long, text = 'hello') => engine.chat([{ role: 'system', content: system }, { role: 'user', content: text }], 'off', () => {}, new AbortController().signal)
  /** What the stand-in did, from its log. */
  const did = async (): Promise<string> => { await engine.stop(); return readFileSync(join(folder, 'engine.log'), 'utf8').match(/^(READ|SAVED|RESTORED) \d+$/gm)?.join(', ') ?? '' }
  const kept = (): string[] => readdirSync(join(folder, 'prepared'))
  afterEach(() => engine.stop())

  it('reads the instructions once, and takes them from the disk the next time', async () => {
    await load(); const a = await say(); await say(long, 'another one')
    expect(await did()).toMatch(/^READ (\d+), SAVED \1$/)
    await load(); const b = await say()
    expect(await did()).toMatch(/^RESTORED \d+$/)
    expect(b.text).toBe(a.text)
    expect(kept()).toHaveLength(1)
  })
  it('keeps nothing of the conversation: the state is the same for any first message', async () => {
    await load(); await say(long, 'a secret'); await did()
    await load(); await say(long, 'something else entirely')
    expect(await did()).toMatch(/^RESTORED/)
  })
  it('reads again when a word of the instructions changed', async () => { await load(); await say(); await did(); await load(); await say(`${long} more`); expect(await did()).toMatch(/^READ/); expect(kept()).toHaveLength(2) })
  it('takes the start back for every new chat with tools, and puts the chat before aside first', async () => {
    const tools = [{ type: 'function' as const, function: { name: 'look', description: 'Looks.', parameters: { type: 'object', properties: {} } } }], signal = new AbortController().signal
    const chat = (turns: { role: 'system' | 'user' | 'assistant'; content: string }[]) => engine.chat([{ role: 'system', content: long }, ...turns], 'off', () => {}, signal, { tools }), one = { role: 'user' as const, content: 'one' }, two = { role: 'user' as const, content: 'two' }
    await load(); await chat([one]); await chat([one, { role: 'assistant', content: 'Yes.' }, two])
    // Going on in a chat needs nothing of this. A new one gets the start back, also the one after it.
    await chat([two]); await say('Be short.', 'a question of the app itself'); await chat([one])
    expect(await did()).toMatch(/^READ (\d+), SAVED \1, READ 1, RESTORED \1, READ 1, RESTORED \1$/)
    expect(kept()).toHaveLength(1)
  })
  it('takes the start back when notes take the place of a chat, and when a chat from before is opened, but not while one just goes on', async () => {
    const tools = [{ type: 'function' as const, function: { name: 'look', description: 'Looks.', parameters: { type: 'object', properties: {} } } }], signal = new AbortController().signal
    const user = (content: string) => ({ role: 'user' as const, content }), yes = { role: 'assistant' as const, content: 'Yes.' }
    const chat = (...turns: { role: 'user' | 'assistant'; content: string }[]) => engine.chat([{ role: 'system', content: long }, ...turns], 'off', () => {}, signal, { tools })
    await load(); await chat(user('one'), yes, user('two')); await chat(user('one'), yes, user('two'), yes, user('three'))
    await chat(user('Notes: we counted.'), yes, user('four')); await chat(user('Notes: we counted.'), yes, user('four'), yes, user('five'))
    // The first one again: the engine still holds it aside, and going back to the start would lose it.
    await chat(user('one'), yes, user('two'), yes, user('three'), yes, user('six'))
    expect(await did()).toMatch(/^READ (\d+), SAVED \1, READ 1, RESTORED \1$/)
    // Loaded again, nothing is held aside.
    await load(); await chat(user('one'), yes, user('seven')); await chat(user('other'), yes, user('eight'))
    expect(await did()).toMatch(/^RESTORED (\d+), READ 1, RESTORED \1$/)
  })
  it.each(['slim', 'smallest'] as const)('prepares and counts the same %s start it sends', async (way) => {
    const names = ['look_back', 'remind_me', 'set_schedule', 'schedules']
    const tools = slimTools(way, described(names), new Set()), system = { role: 'system' as const, content: slimInstructions(way, long, names) }
    await load(0, true)
    await engine.chat([system, { role: 'user', content: 'hello' }], 'off', () => {}, new AbortController().signal, { tools })
    await engine.stop()
    const starts = [...readFileSync(join(folder, 'engine.log'), 'utf8').matchAll(/^START (.+)$/gm)].map((hit) => JSON.parse(hit[1]!) as { path: string; system: unknown; tools: unknown })
    expect(starts.map((entry) => entry.path)).toEqual(expect.arrayContaining(['/apply-template', '/v1/chat/completions/input_tokens', '/v1/chat/completions']))
    for (const { path, ...start } of starts) expect(start, path).toEqual({ system, tools })
  })
  it('keeps the start of another folder only when it comes back', async () => {
    const tools = [{ type: 'function' as const, function: { name: 'look', description: 'Looks.', parameters: { type: 'object', properties: {} } } }], chat = (folder: string) => engine.chat([{ role: 'system', content: `${folder} ${long}` }, { role: 'user', content: 'Hello' }], 'off', () => {}, new AbortController().signal, { tools })
    await load(); await chat('one'); await chat('two'); await chat('three'); expect(kept()).toHaveLength(1)
    await chat('two'); expect(kept()).toHaveLength(2); await chat('two')
    expect(await did()).toMatch(/^READ (\d+), SAVED \1, READ (\d+), SAVED \2, READ 1, RESTORED \2$/)
  })
  it('asks only once whether a start that is read quickly is worth it', async () => {
    const tools = [{ type: 'function' as const, function: { name: 'look', description: 'Looks.', parameters: { type: 'object', properties: {} } } }], chat = (text: string) => engine.chat([{ role: 'system', content: long }, { role: 'user', content: text }], 'off', () => {}, new AbortController().signal, { tools })
    await load(60_000); await chat('one'); await chat('two'); await chat('three')
    expect(await did()).toMatch(/^READ \d+$/); expect(kept()).toHaveLength(0)
  })
  it('answers anyway when the file is damaged, and throws it away', async () => {
    await load(); await say(); await did()
    const file = join(folder, 'prepared', kept()[0]!)
    writeFileSync(file, '5')
    await load(); expect((await say()).text).toContain('hello')
    await did()
    expect(kept()).toHaveLength(0)
    expect(readFileSync(join(folder, 'engine.log'), 'utf8')).toContain('could not be kept or taken back')
  })
  it('leaves short instructions and fast models alone', async () => {
    await load(); await say('Be kind.'); expect(await did()).toBe('')
    await load(60_000); await say(); expect(await did()).toMatch(/^READ \d+$/)
    expect(kept()).toHaveLength(0)
    expect(statSync(join(folder, 'prepared')).isDirectory()).toBe(true)
  })
})

describe('a thought that takes too long', () => {
  let engine: Engine
  const spec = CATALOG.find((m) => m.id === 'dense-4b')!, heard: { text?: string; thinking?: string; again?: true }[] = []
  const say = (text: string, effort: 'low' | 'off', extras: object, signal = new AbortController().signal) => engine.chat([{ role: 'user', content: text }], effort, (d) => { heard.push(d) }, signal, extras)
  beforeEach(async () => {
    heard.length = 0
    engine = new Engine(folder, (_, args) => ({ program: process.execPath, args: [join(import.meta.dirname, '..', 'fake-engine.mjs'), ...args] }), { worthMs: 1e9, thermometer: async () => null })
    const shape = spec as Runnable, f = fit(shape, LAPTOP)
    await engine.start({ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' } as Parameters<Engine['start']>[0], { model: { id: 'm', specId: null, name: 'M', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts: {} as InstalledModel['facts'], downloaded: false, addedAt: '' }, shape, sampling: spec.sampling, hasDraftHead: false }, f, place(shape, LAPTOP, f.tuning))
  })
  afterEach(() => engine.stop())
  it('ends at twice the time, and the answer comes all the same and says so', async () => {
    const a = await say('ponder this', 'low', { seconds: 0.2 })
    expect(a.text).not.toBe(''); expect(a.text).not.toContain('Hmm'); expect(a.stats.hurried).toBe(true); expect(a.stats.seconds).toBeGreaterThanOrEqual(0.4); expect(a.stats.writtenTokens).toBeGreaterThan(5)
  })
  it('says when the screen was off, and then keeps no speed of it', async () => {
    let dark = true
    const e = new Engine(folder, (_, args) => ({ program: process.execPath, args: [join(import.meta.dirname, '..', 'fake-engine.mjs'), ...args] }), { worthMs: 1e9, thermometer: async () => null, dark: async () => dark }), shape = spec as Runnable, f = fit(shape, LAPTOP)
    await e.start({ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' } as Parameters<Engine['start']>[0], { model: { id: 'm', specId: null, name: 'M', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts: {} as InstalledModel['facts'], downloaded: false, addedAt: '' }, shape, sampling: spec.sampling, hasDraftHead: false }, f, place(shape, LAPTOP, f.tuning))
    const ask = () => e.chat([{ role: 'user', content: 'hello' }], 'off', () => {}, new AbortController().signal)
    try { expect((await ask()).stats.dark).toBe(true); dark = false; expect((await ask()).stats).not.toHaveProperty('dark') } finally { await e.stop() }
  })
  it('leaves an answer alone that has begun, however long it is', async () => {
    const a = await say('a long 80', 'low', { seconds: 0.1 })
    expect(a.stats.seconds).toBeGreaterThan(0.3); expect(a.text).toContain('w79'); expect(a.stats.hurried).toBeUndefined()
  })
  it('has no clock without a limit, and the user can stop it at any time', async () => {
    const c = new AbortController(); setTimeout(() => c.abort(), 500)
    const a = await say('ponder this', 'low', {}, c.signal).catch((e: Error) => e)
    expect(a instanceof Error || !('hurried' in a.stats)).toBe(true); expect(heard.some((d) => d.text)).toBe(false)
  })
})
