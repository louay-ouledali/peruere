import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { InstalledModel, Message } from '@app/shared'
import { Engine, type Senses } from '../../src/engine/engine.ts'
import { HeatWatch, heatOf, linuxFiles, type Thermometer } from '../../src/engine/heat.ts'
import { MemoryWatch } from '../../src/engine/memory.ts'
import { processTools, roomToGrow } from '../../src/engine/windows.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

const PLENTY = { ram: 9e9, reservable: 20e9 }, SHORT = { ram: 1.4e9, reservable: 20e9 }, GONE = { ram: 0.4e9, reservable: 20e9 }

describe('the memory watch', () => {
  const run = (w: MemoryWatch, f: typeof PLENTY, n: number) => { let r = { low: false, stop: false }; for (let i = 0; i < n; i++) r = w.see(f); return r }
  it('ignores a dip, warns first and stops later', () => {
    const w = new MemoryWatch()
    expect(run(w, GONE, 3)).toEqual({ low: false, stop: false })
    expect(run(w, PLENTY, 1)).toEqual({ low: false, stop: false })
    expect(run(w, GONE, 4)).toEqual({ low: true, stop: false })
    expect(run(w, GONE, 4)).toEqual({ low: true, stop: true })
  })
  it('only warns while it is short but not critical, and takes the warning back when there is clearly room', () => {
    const w = new MemoryWatch()
    expect(run(w, SHORT, 100)).toEqual({ low: true, stop: false })
    expect(run(w, { ram: 1.9e9, reservable: 20e9 }, 10).low).toBe(true)
    expect(run(w, PLENTY, 1).low).toBe(false)
  })
  it('watches what Windows can still promise too', () => expect(run(new MemoryWatch(), { ram: 9e9, reservable: 0.5e9 }, 8)).toEqual({ low: true, stop: true }))
})

describe('the room of the page file', () => {
  const disk = (d: string) => (d === 'X:' ? null : { bytes: 992e9, free: 448e9 })
  it('counts what Windows can add by itself', () => expect(roomToGrow(['?:\\pagefile.sys'], 33.75e9, 2.1e9, disk)).toBeCloseTo(33.75e9 * 3 - 2.1e9, -6))
  it('stays below an eighth of the drive, and leaves the disk some room', () => {
    expect(roomToGrow(['C:\\pagefile.sys 0 0'], 128e9, 0, disk)).toBe(124e9)
    expect(roomToGrow(['?:\\pagefile.sys'], 32e9, 0, () => ({ bytes: 992e9, free: 15e9 }))).toBe(5e9)
    expect(roomToGrow(['?:\\pagefile.sys'], 32e9, 0, () => ({ bytes: 992e9, free: 3e9 }))).toBe(0)
  })
  it('takes a size the user set as the end', () => expect(roomToGrow(['C:\\pagefile.sys 1024 4096'], 32e9, 1024 * 1_048_576, disk)).toBe(3072 * 1_048_576))
  it('adds nothing without a page file, or when the setting is unreadable', () => { for (const s of [[], [''], ['nonsense'], ['X:\\pagefile.sys 0 0']]) expect(roomToGrow(s, 32e9, 0, disk)).toBe(0) })
  it('reads this computer', async () => { const f = (await processTools()).free(); expect(f.ram).toBeGreaterThan(0); expect(f.reservable).toBeGreaterThan(0) })
})

describe('the heat watch', () => {
  let now = 0
  const watch = () => { now = 0; return new HeatWatch(88, () => now) }
  const run = (w: HeatWatch, t: number | null, seconds: number) => { let r = w.see(t); for (let s = 0; s < seconds; s += 3) { now += 3_000; r = w.see(t) } return r }
  it('stops after 90 seconds above the limit, not before', () => { const w = watch(); expect(run(w, 92, 87)).toMatchObject({ hot: true, stop: false }); expect(run(w, 92, 3).stop).toBe(true) })
  it('starts again after one cooler reading', () => { const w = watch(); run(w, 95, 84); w.see(88); expect(run(w, 95, 84).stop).toBe(false) })
  it('does nothing at the limit itself', () => expect(run(watch(), 88, 600)).toEqual({ watched: true, hot: false, stop: false }))
  it('says when it is blind, and never stops on a guess', () => { const w = watch(); run(w, 95, 60); expect(run(w, null, 18)).toEqual({ watched: false, hot: false, stop: false }); expect(w.see(95).stop).toBe(false) })
  it('does not count the time the computer slept', () => { const w = watch(); run(w, 95, 30); now += 3_600_000; expect(w.see(95)).toMatchObject({ hot: true, stop: false }) })
  it('bridges one reading that fails', () => { const w = watch(); run(w, 95, 60); run(w, null, 6); expect(run(w, 95, 30).stop).toBe(true) })
})

describe('the thermometer', () => {
  let root: string
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'heat-')) })
  afterEach(() => rmSync(root, { recursive: true, force: true }))
  const card = (crit?: string): void => { const at = join(root, 'card1', 'device', 'hwmon', 'hwmon3'); mkdirSync(at, { recursive: true }); writeFileSync(join(root, 'card1', 'device', 'vendor'), '0x1002\n'); writeFileSync(join(at, 'temp1_input'), '64000\n'); if (crit) writeFileSync(join(at, 'temp1_crit'), crit) }
  it('reads an AMD card on Linux with its own limit', async () => { card('100000\n'); const t = await linuxFiles(root, '0x1002'); expect(await t!.read()).toBe(64); expect(t).toMatchObject({ limit: 100, from: 'card' }) })
  it('takes the careful limit when the card gives none, or a silly one', async () => { card('0\n'); expect(await linuxFiles(root, '0x1002')).toMatchObject({ limit: 88, from: 'default' }) })
  it('has none for other cards', async () => { expect(await linuxFiles(root, '0x1002')).toBeNull(); expect(await heatOf({ ...LAPTOP.gpus[0]!, vendor: 'apple' })).toBeNull() })
})

describe('a model on a computer in trouble', () => {
  const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs')
  let folder: string, service: Service, free = PLENTY, degrees: number | null = 60, meter: Thermometer | null
  const model: InstalledModel = { id: 'm1', specId: 'dense-4b', name: 'Small', files: [{ path: 'm.gguf', bytes: 1, role: 'weights' }], bytes: 1, facts: { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }, downloaded: false, addedAt: '' }
  const shelf = { catalog: () => CATALOG, models: () => [model, { ...model, id: 'm2' }], engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' }], engineBuilds: () => [], bestEngine: () => null, downloads: () => [], onDownload: () => {}, close: async () => {} } as unknown as Shelf
  const senses: Senses = { free: () => free, thermometer: async () => meter, tickMs: 5, heatMs: 5 }
  const until = async (what: () => boolean): Promise<void> => { for (let i = 0; i < 600 && !what(); i++) await new Promise((r) => setTimeout(r, 10)); expect(what()).toBe(true) }
  const ask = async (text: string, modelId = 'm1'): Promise<string> => { const s = service.sessions.create({ kind: 'chat', modelId }); await service.handlers['chat.send']({ sessionId: s.id, text }); return s.id }
  const answer = (id: string): Message => service.sessions.messages(id).findLast((m) => m.role === 'assistant')!
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'protect-')); writeFileSync(join(folder, 'engine.exe'), '')
    free = PLENTY; degrees = 60; process.env.FAKE_WORDS = '130'; meter = { read: async () => degrees, limit: 88, from: 'default', close: () => {} }
    service = new Service({ folder, version: '0', shelf, readHardware: async () => LAPTOP, engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] }), senses) })
  })
  afterEach(async () => { delete process.env.FAKE_WORDS; await service.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

  it('is stopped when memory runs out, and keeps every word and thought written so far', async () => {
    let live = ''
    service.onPush((topic, d) => { if (topic === 'answer.delta') { live += (d as { text?: string }).text ?? ''; if (live.length > 300) free = GONE } })
    const id = await ask('a long one')
    await until(() => answer(id).state !== 'streaming')
    expect(answer(id)).toMatchObject({ state: 'failed', halt: 'memory', text: live, thinking: 'Hmm. ' })
    expect(answer(id).error).toContain('almost out of memory')
    expect(live.length).toBeGreaterThan(300)
    await until(() => service.engine.status.state === 'failed')
    await until(() => readFileSync(join(folder, 'engine.log'), 'utf8').includes('RAM free: 400000000 bytes'))
  })
  it('carries on when the user says so, also with a new load, until it is unloaded', async () => {
    service.onPush((topic) => { if (topic === 'answer.delta') free = GONE })
    const id = await ask('a long one')
    await until(() => answer(id).state === 'failed')
    await service.handlers['engine.carryOn']({ modelId: 'm1' })
    await service.handlers['chat.send']({ sessionId: id, text: 'a long one again' })
    await until(() => service.sessions.messages(id).length === 4 && answer(id).state !== 'streaming')
    expect(answer(id).state).toBe('done')
    expect(service.engine.status.low).toEqual({ goesOn: true })
    await service.handlers['engine.stop'](undefined)
    expect(service.engine.status.low).toBeNull()
    const next = await ask('a long one')
    await until(() => answer(next).state !== 'streaming')
    expect(answer(next)).toMatchObject({ state: 'failed', halt: 'memory' })
  })
  it('warns before it stops, and the yes counts for this model only', async () => {
    free = SHORT
    const id = await ask('a long one')
    await until(() => service.engine.status.low?.goesOn === false)
    service.engine.carryOn('m2')
    free = GONE
    await until(() => answer(id).state !== 'streaming')
    expect(answer(id)).toMatchObject({ state: 'failed', halt: 'memory' })
  })
  it('only warns with overload turned on', async () => {
    service.preferences.set({ overload: true })
    free = GONE
    const id = await ask('a long one')
    await until(() => answer(id).state !== 'streaming')
    expect(answer(id).state).toBe('done')
    expect(service.engine.status.low).toEqual({ goesOn: true })
  })
  it('is stopped by heat even with overload and a carry on', async () => {
    const real = performance.now.bind(performance)
    let ahead = 0
    performance.now = () => real() + ahead
    try {
      service.preferences.set({ overload: true }); service.engine.carryOn('m1'); degrees = 97
      let closed = 0
      meter!.close = () => { closed++ }
      const id = await ask('a long one')
      await until(() => service.engine.status.heat?.hot === true)
      // The clock runs ten seconds with every reading, below the 15 that would count as a gap.
      meter!.read = async () => { ahead += 10_000; return degrees }
      await until(() => answer(id).state !== 'streaming')
      expect(answer(id)).toMatchObject({ state: 'failed', halt: 'heat' })
      expect(answer(id).error).toContain('hotter than 88 °C')
      await until(() => service.engine.status.state === 'failed')
      expect(service.engine.heat).toBeNull()
      expect(closed).toBe(1)
    } finally { performance.now = real }
  })
  it('says when the heat cannot be watched, and goes on', async () => {
    meter = null
    const id = await ask('hello')
    await until(() => answer(id).state === 'done')
    expect(service.engine.status.heat).toMatchObject({ watched: false })
    expect(existsSync(join(folder, 'engine.log'))).toBe(true)
  })
})
