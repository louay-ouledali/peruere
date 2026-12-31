import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { InstalledModel } from '@app/shared'
import { Engine, type Extras, type Turn } from '../../src/engine/engine.ts'
import { fit } from '../../src/tuning/tuner.ts'
import { place, type Runnable } from '../../src/tuning/place.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

// A request is counted once, however many ask how long it is.
const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs'), spec = CATALOG.find((m) => m.id === 'dense-4b')!
let folder: string, engine: Engine
const load = async (): Promise<void> => {
  const model: InstalledModel = { id: 'm', specId: null, name: 'M', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts: {} as InstalledModel['facts'], downloaded: false, addedAt: '' }
  const shape = spec as Runnable, f = fit(shape, LAPTOP)
  await engine.start({ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' } as Parameters<Engine['start']>[0], { model, shape, sampling: spec.sampling, hasDraftHead: false }, f, place(shape, LAPTOP, f.tuning))
}
beforeEach(async () => { folder = mkdtempSync(join(tmpdir(), 'count-')); writeFileSync(join(folder, 'engine.exe'), ''); writeFileSync(join(folder, 'm.gguf'), 'x'); engine = new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] }), { thermometer: async () => null }); await load() })
afterEach(async () => { await engine.stop(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

const turns = (text = 'hello there'): Turn[] => [{ role: 'system', content: 'Be kind.' }, { role: 'user', content: text }]
const chat = (list: Turn[], extras: Extras = {}) => engine.chat(list, 'off', () => {}, new AbortController().signal, extras)
/** What the stand-in was asked for, from its log. */
const did = async (what: 'COUNTED' | 'LIMIT'): Promise<number[]> => { await engine.stop(); return (readFileSync(join(folder, 'engine.log'), 'utf8').match(new RegExp(`^${what} \\d+$`, 'gm')) ?? []).map((l) => Number(l.split(' ')[1])) }
const tools = [{ type: 'function', function: { name: 'look', description: 'Looks.', parameters: {} } }] as NonNullable<Extras['tools']>

it('counts once on the plain way, and the limit of the answer is the one of a fresh count', async () => {
  const n = await engine.count(turns()); await chat(turns())
  expect(await did('COUNTED')).toEqual([n])
  const reused = await did('LIMIT')
  await load(); await chat(turns())
  expect(await did('LIMIT')).toEqual(reused); expect(reused).toHaveLength(1)
})
it('counts anew after any change: words, tools, pictures, another load', async () => {
  const n = await engine.count(turns()); expect(await engine.count(turns())).toBe(n)
  expect(await engine.count(turns('hello there you'))).toBe(n + 1)
  await engine.count(turns(), { tools })
  expect(await engine.count([turns()[0]!, { ...turns()[1]!, pictures: [{ type: 'image/png', data: 'AAAA' }] }])).toBeGreaterThan(n)
  expect(await did('COUNTED')).toHaveLength(4)
  await load(); await engine.count(turns())
  expect(await did('COUNTED')).toHaveLength(1)
})
it('keeps the limit when the room is nearly full', async () => {
  const full = turns(Array.from({ length: fit(spec as Runnable, LAPTOP).tuning.contextTokens - 500 }, () => 'w').join(' '))
  await engine.count(full); await chat(full)
  const a = await did('LIMIT')
  await load(); await chat(full)
  expect(await did('LIMIT')).toEqual(a); expect(a[0]).toBeLessThan(600)
})
it('counts a message of a chat once from start to end', async () => {
  const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => [{ id: 'm', specId: 'dense-4b', name: 'M', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' }], addModels: async () => [], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null,
    engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  const service = new Service({ folder, version: '0', shelf, readHardware: async () => LAPTOP, engine })
  await service.ready
  const s = await service.handlers['sessions.create']({ kind: 'chat', modelId: 'm' })
  const say = async (text: string): Promise<void> => {
    await service.handlers['chat.send']({ sessionId: s.id, text })
    for (let i = 0; i < 600 && (service.sessions.get(s.id).state !== 'idle' || service.chat.working(s.id)); i++) await new Promise((r) => setTimeout(r, 15))
  }
  await say('Hello.'); await say('And once more.')
  await service.close()
  const log = readFileSync(join(folder, 'engine.log'), 'utf8')
  expect(log.match(/^COUNTED/gm)).toHaveLength(log.match(/^LIMIT/gm)!.length)
})
