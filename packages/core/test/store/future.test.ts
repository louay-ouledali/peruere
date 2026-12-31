import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EngineBuild } from '@app/shared'
import { Engine, type Answer } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import { QUIET_MS } from '../../src/sessions/quiet.ts'
import { Bring } from '../../src/store/bring.ts'
import { officialHost } from '../../src/store/downloads.ts'
import { DAY, WEEK } from '../../src/store/engine-news.ts'
import { Front } from '../../src/store/front.ts'
import { openShelf } from '../../src/store/index.ts'
import { canTalk } from '../../src/store/kinds.ts'
import { architectures, SOURCE_LIMIT } from '../../src/store/releases.ts'
import { OLD_PC } from '../tuning/samples.ts'
import { hub, SHA } from './hub.ts'
import { until } from './local-server.ts'
import { makeZip } from './make-archive.ts'
import { makeModel } from './make-gguf.ts'

const REPO = 'ggml-org/llama.cpp', OLD = 'b13689', NEXT = 'b14000', LAST = 'b14001', FAMILY = 'future-chat.2'
const list = `/repos/${REPO}/releases?per_page=30&page=1`
const source = (v: string) => `/${REPO}/${v}/src/llama-arch.cpp`
const archivePath = (v: string) => `/${REPO}/releases/download/${v}/llama-${v}-bin.zip`
const buildId = (v: string) => `llama.cpp-${v}-cpu`
const gguf = (arch: string) => makeModel(arch, 2, { 'attention.head_count': 2, embedding_length: 8 }, () => ({ 'attn_q.weight': [8, 8], 'attn_k.weight': [8, 8], 'attn_v.weight': [8, 8] }))
const cpp = (families: string[]) => `static const std::map<llm_arch, const char *> LLM_ARCH_NAMES = {\n${families.map((f, i) => `    { LLM_ARCH_FAKE_${i}, "${f}" },`).join('\n')}\n};\n`
const repo = 'example/Future-GGUF', option = 'Future-Q4_0'
const quiet = { quietMs: QUIET_MS, plugged: true, saving: false, heat: 30, short: false, full: false, quietTime: false, talk: false }

class StandIn extends Engine {
  starts: [string, string][] = []
  fails = new Set<string>()
  plan: Parameters<Engine['start']> | null = null
  probes = 0
  beforeStart?: (version: string) => Promise<void>
  override get loadedPlan() { return this.plan }
  override async check(): Promise<void> {}
  override async start(...plan: Parameters<Engine['start']>): Promise<void> {
    const [engine, { model }, fit] = plan
    this.starts.push([engine.version, model.id])
    await this.beforeStart?.(engine.version)
    if (this.fails.has(engine.version)) throw new Error('The made-up driver refused the engine.')
    this.plan = plan
    this.status = { state: 'ready', modelId: model.id, contextTokens: fit.tuning.contextTokens, backend: engine.backend, fit }
  }
  override async stop(): Promise<void> {
    this.plan = null
    this.status = { state: 'stopped', modelId: null, contextTokens: null, backend: null, fit: null }
  }
  override async chat(): Promise<Answer> {
    this.probes++
    return { text: 'Hello!', thinking: '', calls: [], cut: false, stats: { readTokens: 7, cachedTokens: 0, writtenTokens: 2, readPerSecond: 100, writePerSecond: 10, seconds: 1 } }
  }
}

let web: Awaited<ReturnType<typeof hub>>, folder: string, now: number
let close: (() => Promise<void>) | undefined
let base: EngineBuild
let archive: Buffer

function publish(...versions: string[]): void {
  for (const v of versions) web.files.set(archivePath(v), archive)
  web.special.set(list, web.json(versions.map((v) => ({
    tag_name: v, draft: false, published_at: '2027-01-03T00:00:00Z',
    assets: [{ name: `llama-${v}-bin.zip`, browser_download_url: `https://github.com${archivePath(v)}`, state: 'uploaded', size: archive.length, digest: `sha256:${web.sum(archive)}` }],
  }))))
}

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'future-models-'))
  now = Date.parse('2027-01-03T12:00:00Z')
  web = await hub()
  archive = makeZip([{ name: process.platform === 'win32' ? 'llama-server.exe' : 'llama-server', data: 'fake', mode: 0o100755 }, { name: 'ggml-cpu.dll', data: 'fake' }])
  base = { id: buildId(OLD), engine: 'llama.cpp', os: 'windows', arch: 'x64', backend: 'cpu', vendors: [], version: OLD, files: [web.add(`llama-${OLD}-bin.zip`, archive)] }
  publish(NEXT)
  web.special.set(source(NEXT), (_q, r) => r.end(cpp(['llama', FAMILY, 'kokoro', 'future-embedding'])))
  web.repo(repo, { [`${option}.gguf`]: gguf(FAMILY) }, { pipeline_tag: 'text-generation', gguf: { architecture: FAMILY } })
  const fetch = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.origin === 'https://github.com' && url.pathname.startsWith(`/${REPO}/releases/download/`)) return fetch(web.origin + url.pathname, init)
    if (url.origin !== web.origin) throw new Error('This fixture only talks to its made-up server.')
    return fetch(input, init)
  })
})

afterEach(async () => {
  await close?.()
  close = undefined
  vi.restoreAllMocks()
  await web.close()
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

const openStore = () => openShelf(join(folder, 'store'), {
  catalog: () => [], engineBuilds: () => [base], shop: web.parts, releases: web.parts, now: () => now,
  downloads: { allowed: (u) => web.allowed(u) || officialHost(u), freeSpace: async () => 1e12, retryMs: [5] },
})

async function openApp() {
  const shelf = await openStore(), engine = new StandIn(folder)
  const senses = { ...quiet }
  const service = new Service({ folder, version: 'test', shelf, engine, readHardware: async () => OLD_PC,
    still: { idleMs: () => null, plugged: () => true, full: () => false }, quietSenses: () => senses, better: { every: 0 },
  })
  close = async () => { await shelf.close(); await service.close() }
  await service.ready
  await service.handlers['settings.set']({ modelsFolder: join(folder, 'models') })
  await shelf.download({ engineId: base.id }, folder)
  await until(() => shelf.engines().some((e) => e.id === base.id))
  const own = join(folder, 'known.gguf')
  writeFileSync(own, gguf('llama'))
  const [known] = await shelf.addModels(own)
  return { ask: service.handlers, shelf, service, engine, senses, known: known! }
}

it('reads only architecture names in the tagged table, with a fixed route and a size limit', async () => {
  expect(await architectures(NEXT, web.parts)).toEqual(['llama', FAMILY])
  const before = web.seen.length
  for (const untrusted of ['main', '../../b14000', 'b14000\n']) await expect(architectures(untrusted, web.parts)).rejects.toThrow(/release tag/)
  expect(web.seen).toHaveLength(before)
  for (const bad of ['<html>Not C++</html>', `${cpp(['llama'])}${' '.repeat(SOURCE_LIMIT)}`, cpp(['bad/family', 'UPPERCASE'])]) {
    web.special.set(source(LAST), (_q, r) => r.end(bad))
    await expect(architectures(LAST, web.parts)).rejects.toThrow(/could not be read/)
  }
  web.special.set(source(LAST), (_q, r) => r.writeHead(302, { location: `${web.origin}/other` }).end())
  await expect(architectures(LAST, web.parts)).rejects.toThrow(/could not be read/)
  expect(web.seen.some((r) => r.path === '/other')).toBe(false)
})

it('keeps the baseline and the last usable answers with no web or after a network failure', async () => {
  const shelf = await openStore()
  close = () => shelf.close()
  await shelf.checkEngineNews!(false)
  expect(web.seen).toEqual([])
  expect(canTalk('llama')).toEqual({ state: 'yes' })
  expect(canTalk(FAMILY)).toEqual({ state: 'no' })
  await Promise.all([shelf.checkEngineNews!(true), shelf.checkEngineNews!(true)])
  expect(shelf.engineReleases!(base)[0]?.build.version).toBe(NEXT)
  expect(await shelf.engineFamilies!(NEXT, true)).toEqual(['llama', FAMILY])
  await shelf.close()
  const reopened = await openStore()
  close = () => reopened.close()
  await reopened.checkEngineNews!(true)
  expect(web.seen.filter((r) => r.path === list)).toHaveLength(1)
  expect(await reopened.engineFamilies!(NEXT, false)).toEqual(['llama', FAMILY])
  now += DAY
  web.special.set(list, (_q, r) => r.writeHead(503).end())
  await reopened.checkEngineNews!(true)
  await reopened.checkEngineNews!(true)
  expect(web.seen.filter((r) => r.path === list)).toHaveLength(2)
  expect(reopened.engineNewsProblem!()).toMatch(/GitHub/)
  expect(reopened.engineReleases!(base)[0]?.build.version).toBe(NEXT)
})

it('shows a future model as soon as a published downloadable engine knows it', async () => {
  const { ask, shelf } = await openApp()
  publish(LAST, NEXT)
  web.special.set(source(LAST), (_q, r) => r.end(cpp(['llama'])))
  const card = (await ask['shop.look']({ repo })).options[0]!
  expect(card).toMatchObject({ bytes: gguf(FAMILY).length, compatibility: { state: 'newer', version: NEXT, engineId: buildId(NEXT), bytes: archive.length } })
  expect(shelf.engines()).toHaveLength(1)
  web.repo('example/Vectors-GGUF', { 'Vectors-Q4_0.gguf': gguf(FAMILY) }, { pipeline_tag: 'feature-extraction' })
  expect((await ask['shop.look']({ repo: 'example/Vectors-GGUF' })).options[0]).toMatchObject({ facts: null, problem: expect.stringMatching(/conversations/) })
})

it('automatically includes a recent family with an available engine in the store front', async () => {
  const shelf = await openStore()
  close = () => shelf.close()
  const model = { id: repo, gguf: { architecture: FAMILY, total: 1e9 }, createdAt: new Date(now).toISOString(), pipeline_tag: 'text-generation', likes: 90, downloads: 4_000 }
  const match = web.special.get.bind(web.special)
  web.special.get = (key) => key.startsWith('/api/models?') ? web.json(new URL(key, web.origin).searchParams.get('sort') === 'createdAt' ? [model] : []) : match(key)
  const front = new Front({ file: join(folder, 'front.json'), shop: shelf.shop!, catalog: () => [], models: () => [], hardware: async () => OLD_PC,
    suggest: () => [], look: async () => { throw new Error('No details needed') }, tested: () => [], line: () => null, onChange: () => {}, now: () => now,
    compatibility: async () => (arch) => arch === FAMILY ? { state: 'newer', version: NEXT, engineId: buildId(NEXT), bytes: archive.length } : canTalk(arch),
  })
  await front.open()
  await front.settled()
  expect((await front.open()).rows.find((r) => r.id === 'new')?.cards).toMatchObject([{ repo, compatibility: { state: 'newer' } }])
})

it('confirms both sizes once, downloads the engine first and changes engines after both starts', async () => {
  const { ask, shelf, engine, known } = await openApp()
  await ask['engine.start']({ modelId: known.id })
  const [shown] = (await ask['shop.look']({ repo })).options
  await expect(ask['downloads.start']({ shop: { repo, option } })).rejects.toThrow(/review/i)
  await expect(ask['downloads.start']({ shop: { repo, option, engineId: buildId(NEXT), revision: 'b'.repeat(40) } })).rejects.toThrow(/files have changed/)
  let release!: () => void
  const gate = new Promise<void>((ok) => { release = ok })
  engine.beforeStart = (v) => v === NEXT ? gate : Promise.resolve()
  const job = await ask['downloads.start']({ shop: { repo, option, engineId: buildId(NEXT), revision: SHA } })
  try {
    expect(job.totalBytes).toBe(shown!.bytes)
    await until(() => engine.starts.some(([v, id]) => v === NEXT && id === job.id))
    expect(await ask['models.installed'](undefined)).toMatchObject([{ id: known.id }])
    expect(await ask['settings.get'](undefined)).toMatchObject({ engineId: null })
    const bytes = web.seen.filter((r) => !r.range).map((r) => r.path)
    expect(bytes.indexOf(archivePath(NEXT))).toBeLessThan(bytes.findIndex((p) => p.endsWith(`/${option}.gguf`)))
  } finally { release() }
  await until(() => shelf.models().some((m) => m.id === job.id && !m.chatCheck))
  expect(await ask['settings.get'](undefined)).toMatchObject({ engineId: buildId(NEXT) })
  expect(engine.starts.filter(([v]) => v === NEXT)).toEqual([[NEXT, job.id], [NEXT, known.id]])
  expect(engine.probes).toBe(1)
  expect(shelf.engines().map((e) => e.version)).toEqual([OLD, NEXT])
})

it('keeps downloaded files and gives a plain reason when an unfamiliar model does not start', async () => {
  const { ask, shelf, engine, service } = await openApp()
  await ask['engines.updates'](undefined)
  engine.fails.add(NEXT)
  const { id } = await ask['downloads.start']({ shop: { repo, option, engineId: buildId(NEXT), revision: SHA } })
  await until(() => shelf.models().some((m) => m.id === id && m.chatCheck?.state === 'failed'))
  expect((await ask['models.library'](undefined)).find((m) => m.id === id)).toMatchObject({ downloaded: true, useHere: 'Not tested here yet.', chatCheck: { problem: expect.stringContaining('driver refused') } })
  expect((await ask['models.installed'](undefined)).some((m) => m.id === id)).toBe(false)
  expect(service.preferences.all().engineId).toBe(null)
  await expect(ask['engine.start']({ modelId: id })).rejects.toThrow(/driver refused/)
  engine.fails.clear()
  expect((await ask['models.tryChat']({ id })).chatCheck).toBeUndefined()
})

it('admits a maybe model and recognises the same family when bringing a local file', async () => {
  const { ask, shelf, service, engine } = await openApp()
  await ask['engines.updates'](undefined)
  await ask['engines.update']({ id: base.id, version: NEXT })
  await until(() => service.preferences.all().engineId === buildId(NEXT))
  expect((await ask['shop.look']({ repo })).options[0]?.compatibility).toEqual({ state: 'maybe' })
  const lm = join(folder, '.lmstudio', 'models', 'mine')
  mkdirSync(lm, { recursive: true }); writeFileSync(join(lm, 'local.gguf'), gguf(FAMILY))
  const bring = new Bring({ home: folder, env: {}, platform: 'linux', into: () => folder, models: () => shelf.models(), add: shelf.addBrought!,
    compatibility: (arch) => canTalk(arch, shelf.engines().find((e) => e.id === buildId(NEXT))?.families),
  })
  expect((await bring.look('lmstudio'))[0]).toMatchObject({ arch: FAMILY, warning: expect.stringMatching(/before offering/) })
  const { id } = await ask['downloads.start']({ shop: { repo, option } })
  await until(() => shelf.models().some((m) => m.id === id && !m.chatCheck))
  expect(engine.probes).toBe(1)
})

it('reports updates together with hardware facts, keeps a failed update and can go back after success', async () => {
  const { ask, service, shelf, engine, known } = await openApp()
  expect((await ask['settings.get'](undefined)).engineUpdates).toBe('ask')
  const updates = await ask['engines.updates'](undefined)
  expect(updates).toMatchObject([
    { id: base.id, version: OLD, newest: { id: buildId(NEXT), version: NEXT, date: '2027-01-03', bytes: archive.length }, back: null, useHere: expect.stringContaining('processor') },
    { engine: 'ik_llama.cpp', newest: null, useHere: expect.stringContaining('Bring your own copy') },
  ])
  expect(shelf.downloads()).toHaveLength(1)
  await ask['engine.start']({ modelId: known.id })
  engine.fails.add(NEXT)
  await ask['engines.update']({ id: base.id, version: NEXT })
  await until(() => engine.starts.filter(([v]) => v === OLD).length === 2 && service.workshop.state().job === null)
  expect((await ask['engines.updates'](undefined))[0]?.problem).toContain('driver refused')
  expect(engine.plan?.[0].id).toBe(base.id)
  expect(service.preferences.all().engineId).toBe(null)
  engine.fails.clear()
  await ask['engines.update']({ id: base.id, version: NEXT })
  await until(() => service.preferences.all().engineId === buildId(NEXT) && service.workshop.state().job === null)
  expect((await ask['engines.updates'](undefined)).find((e) => e.id === buildId(NEXT))?.back).toMatchObject({ id: base.id, version: OLD })
  await expect(ask['engines.remove']({ id: base.id })).rejects.toThrow(/kept for a week/)
  await ask['engines.back']({ id: buildId(NEXT) })
  expect(engine.plan?.[0].id).toBe(base.id)
  expect(service.preferences.all().engineId).toBe(base.id)
})

it('checks and fetches automatically only while open, permitted and quiet, then retires the prior build after a week', async () => {
  const { ask, shelf, service, senses, known } = await openApp()
  await ask['engine.start']({ modelId: known.id })
  await ask['settings.set']({ engineUpdates: 'self', web: false })
  const unlisten = service.onPush(() => {}, true)
  service.quietTick()
  expect(web.seen.some((r) => r.path === list)).toBe(false)
  await ask['settings.set']({ web: true, engineUpdates: 'never' })
  await ask['engines.updates'](undefined)
  expect(web.seen.some((r) => r.path === list)).toBe(false)
  await ask['settings.set']({ engineUpdates: 'self' })
  senses.plugged = false
  await ask['engines.updates'](undefined)
  expect(web.seen.some((r) => r.path === list)).toBe(false)
  senses.plugged = true
  unlisten()
  service.quietTick()
  expect(web.seen.some((r) => r.path === list)).toBe(false)
  const connected = service.onPush(() => {}, true)
  try {
    await until(() => { service.quietTick(); return service.preferences.all().engineId === buildId(NEXT) && service.workshop.state().job === null })
    expect(web.seen.filter((r) => r.path === list)).toHaveLength(1)
    expect(shelf.engines()).toHaveLength(2)
    const kept = service.preferences.keep<{ from: string; to: string; at: number }[]>('engine history')!
    service.preferences.keep('engine history', kept.map((b) => ({ ...b, at: b.at - WEEK - 1_000 })))
    await until(() => { service.quietTick(); return shelf.engines().length === 1 })
    expect(shelf.engines()[0]?.version).toBe(NEXT)
  } finally { connected() }
})
