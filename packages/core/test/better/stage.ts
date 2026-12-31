import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BetterState, InstalledEngine, InstalledModel } from '@app/shared'
import { Engine, type Senses } from '../../src/engine/engine.ts'
import { Service, type ServiceParts } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

const FAKE = join(import.meta.dirname, 'fake-bench.mjs')
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }

/** The whole service with a stand-in for the engine. `args` holds how it was started each time. */
export function stage(more: Partial<ServiceParts> = {}, shelfMore: Partial<Shelf> = {}, senses: Senses = {}, fakeArgs: (program: string, args: string[]) => string[] = (_, args) => args) {
  const folder = mkdtempSync(join(tmpdir(), 'better-')), args: string[][] = []
  writeFileSync(join(folder, 'engine.exe'), '')
  const model = (id: string, name: string, specId: string | null): InstalledModel => ({ id, specId, name, files: [{ path: join(folder, `${id}.gguf`), bytes: 5, role: 'weights' }], bytes: 5, facts, downloaded: false, addedAt: '' })
  const s = {
    folder, args,
    models: [model('dense-4b', 'Small', 'dense-4b'), model('own-abc', 'Mine', 'dense-12b')],
    engines: [{ id: 'old', engine: 'llama.cpp', version: 'b100', backend: 'cuda', folder, program: 'engine.exe' }, { id: 'new', engine: 'llama.cpp', version: 'b200', backend: 'cuda', folder, program: 'engine.exe' }] as InstalledEngine[],
  }
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => s.models, addModels: async () => [], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null, engines: () => s.engines, addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {}, ...shelfMore,
  }
  const open = (): Service => new Service({ folder, version: '0', shelf, readHardware: async () => LAPTOP, engine: new Engine(folder, (program, a) => { args.push(a); return { program: process.execPath, args: [FAKE, ...fakeArgs(program, a)] } }, { free: () => ({ ram: 9e9, reservable: 9e9 }), thermometer: async () => null, ...senses }), ...more })
  let service = open()
  const until = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 1_200; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)) } throw new Error('It took too long.') }
  const ways = {
    get service() { return service },
    async restart(): Promise<void> { await service.close(); service = open(); await service.ready },
    until, ask: () => service.handlers,
    /** Until nothing runs any more. */
    async over(): Promise<BetterState> { const get = (): BetterState => (service.handlers as unknown as { 'better.get': () => BetterState })['better.get'](); await until(() => !get().job); return get() },
    async close(): Promise<void> { await service.close().catch(() => {}); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) },
  }
  return Object.defineProperties(s, Object.getOwnPropertyDescriptors(ways)) as typeof s & typeof ways
}
export type Stage = ReturnType<typeof stage>
