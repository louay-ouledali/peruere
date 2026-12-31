import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { InstalledModel } from '@app/shared'
import { Engine } from '../../src/engine/engine.ts'
import { callWatch, circles, ROUND } from '../../src/engine/still.ts'
import { place, type Runnable } from '../../src/tuning/place.ts'
import { fit } from '../../src/tuning/tuner.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

const tool = (name: string, ...fields: string[]) => ({ type: 'function' as const, function: { name, description: '', parameters: { type: 'object', properties: Object.fromEntries(fields.map((f) => [f, { type: 'string' }])) } } })

describe('an answer that would never end', () => {
  // Both were seen on 31 December 2026: a call of 9,400 words nobody saw, and an engine that stood still after its first word.
  let engine: Engine, folder: string
  const say = (text: string, extras: object = {}) => engine.chat([{ role: 'user', content: text }], 'off', () => {}, new AbortController().signal, extras)
  const log = (): string => readFileSync(join(folder, 'engine.log'), 'utf8')
  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'still-')); for (const f of ['engine.exe', 'm.gguf']) writeFileSync(join(folder, f), 'x')
    engine = new Engine(folder, (_, args) => ({ program: process.execPath, args: [join(import.meta.dirname, '..', 'fake-engine.mjs'), ...args] }), { worthMs: 1e9, thermometer: async () => null, stillMs: 20 })
    const spec = CATALOG.find((m) => m.id === 'dense-4b')!, shape = spec as Runnable, f = fit(shape, LAPTOP)
    await engine.start({ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' }, { model: { id: 'm', specId: null, name: 'M', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts: {} as InstalledModel['facts'], downloaded: false, addedAt: '' }, shape, sampling: spec.sampling, hasDraftHead: false }, f, place(shape, LAPTOP, f.tuning))
  })
  afterEach(async () => { await engine.stop(); rmSync(folder, { recursive: true, force: true }) })

  it('starts an engine that stands still anew, and the answer comes', async () => {
    const before = engine.pid, a = await say('stand still')
    expect(a.text).not.toBe(''); expect(engine.pid).not.toBe(before); expect(engine.status.state).toBe('ready')
  })
  it('is ready for the next question when it stands still again and again', async () => {
    await expect(say('stand still always')).rejects.toThrow('The engine stopped in the middle of the answer.')
    expect(engine.status.state).toBe('ready'); expect((await say('Hello')).text).not.toBe('')
  })
  it('ends a call that repeats itself and asks once more', async () => {
    const before = engine.pid, a = await say('go round', { tools: [tool('make_pictures', 'wish', 'pictures')] })
    expect(a.text).not.toBe(''); expect(a.calls).toEqual([]); expect(engine.pid).toBe(before); expect(log()).toContain('asked once more')
    await expect(say('go round always', { tools: [tool('make_pictures', 'wish')] })).rejects.toThrow(ROUND)
    expect(engine.status.state).toBe('ready')
  })
})

it('knows a text that goes round in circles from one that is only long', () => {
  const lines = Array.from({ length: 400 }, (_, i) => `Line ${i} of a list.`).join('\n')
  expect(circles('The same again. '.repeat(400), 2_000)).toBe(true); expect(circles(' '.repeat(3_000), 2_000)).toBe(true)
  expect(circles(lines, 2_000)).toBe(false); expect(circles('The same again. '.repeat(20), 2_000)).toBe(false)
  const watch = callWatch([tool('write_file', 'path', 'content'), tool('make_pictures', 'wish')])
  expect(watch({ tool: 'write_file', input: lines.repeat(3) })).toBe(false); expect(watch({ tool: 'write_file', input: '0,0,0,0\n'.repeat(1_000) })).toBe(false); expect(watch({ tool: 'write_file', input: '0,0,0,0\n'.repeat(4_000) })).toBe(true)
  expect(watch({ tool: 'make_pictures', input: lines.repeat(2) })).toBe(true); expect(watch({ tool: 'make_pictures', input: lines.slice(0, 5_000) })).toBe(false); expect(watch({ tool: 'unknown', input: lines.repeat(2) })).toBe(false)
})
