import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { EngineBuild, ModelSpec } from '@app/shared'
import { openShelf } from '../../src/store/index.ts'
import { baselineFamilies } from '../../src/store/kinds.ts'
import { catalog } from '../../src/store/catalog.ts'
import { engineBuilds } from '../../src/store/engines.ts'
import { half, localServer, until } from './local-server.ts'
import { makeTar, makeZip } from './make-archive.ts'
import { makeGguf, makeModel } from './make-gguf.ts'

let base: string
let mine: string
let server: Awaited<ReturnType<typeof localServer>>
let open: Awaited<ReturnType<typeof openShelf>>[]
beforeEach(async () => { base = mkdtempSync(path.join(tmpdir(), 'shelf-')); mine = path.join(base, 'mine'); mkdirSync(mine); server = await localServer(); open = [] })
afterEach(async () => { await Promise.all(open.map((s) => s.close())); await server.close(); rmSync(base, { recursive: true, force: true }) })

const model = (name = 'Test model') => makeModel('llama', 2, { 'attention.head_count': 2, embedding_length: 8 }, () => ({ 'attn_q.weight': [8, 8], 'attn_k.weight': [8, 8], 'attn_v.weight': [8, 8] }), { meta: { 'general.name': name } })
const vision = makeGguf({ meta: { 'general.architecture': 'clip', 'general.type': 'mmproj' }, tensors: [{ name: 'v.x', dims: [4] }] })
const put = (name: string, data: Buffer | string): string => { const f = path.join(mine, name); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, data); return f }
const listing = (folder: string): string[] => (readdirSync(folder, { recursive: true }) as string[]).map((n) => `${n} ${statSync(path.join(folder, n)).mtimeMs}`).sort()

const specs = (): ModelSpec[] => [{ ...catalog()[0]!, id: 'small', name: 'Small', files: [{ ...server.add('small.gguf', model()), role: 'weights' }, { ...server.add('mmproj-F16.gguf', vision), role: 'vision' }] }]
const exe = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
const builds = (): EngineBuild[] => [{ ...engineBuilds()[0]!, id: 'engine-1', backend: 'cuda', version: 'b1', files: [server.add('llama.tar.gz', makeTar([{ name: 'llama-b1/', type: '5' }, { name: `llama-b1/${exe}`, data: 'program', mode: 0o755 }, { name: 'llama-b1/ggml-cuda.dll', data: 'x' }])), server.add('cuda.zip', makeZip([{ name: 'cudart.dll', data: 'y' }]))] }]
const shelf = async () => { const s = await openShelf(path.join(base, 'app'), { catalog: specs, engineBuilds: builds, downloads: { allowed: server.allowed, freeSpace: async () => 1e12, retryMs: [5] } }); open.push(s); return s }
const done = (s: Awaited<ReturnType<typeof shelf>>, id: string) => until(() => ['done', 'failed'].includes(s.downloads().find((d) => d.id === id)?.state ?? ''))

it('downloads a model, lists it with its spec, and keeps it after a restart', async () => {
  const s = await shelf()
  const states: string[] = []
  s.onDownload((d) => states.push(d.state))
  expect(await s.download({ modelId: 'small' }, path.join(base, 'models'))).toMatchObject({ id: 'small', label: 'Small', kind: 'model' })
  await done(s, 'small')
  expect(states.at(-1)).toBe('done')
  const [m] = s.models()
  expect(m).toMatchObject({ id: 'small', specId: 'small', name: 'Small', facts: { arch: 'llama', layers: 2 } })
  expect(m!.files.map((f) => [path.relative(base, f.path).replaceAll('\\', '/'), f.role])).toEqual([['models/small/small.gguf', 'weights'], ['models/small/mmproj-F16.gguf', 'vision']])
  expect(m!.bytes).toBe(model().length + vision.length)
  expect(m).not.toHaveProperty('own')
  await expect(s.download({ modelId: 'small' }, base)).rejects.toThrow(/already on this computer/)
  const again = await shelf()
  expect(again.models()).toEqual(s.models())
  expect(again.downloads()).toEqual([])
})
it('deletes downloaded files only when asked', async () => {
  const s = await shelf()
  await s.download({ modelId: 'small' }, path.join(base, 'models'))
  await done(s, 'small')
  const file = s.models()[0]!.files[0]!.path
  await s.removeModel('small', false)
  expect(s.models()).toEqual([])
  expect(existsSync(file)).toBe(true)
  // Added by hand now: it's the same model, but no longer the app's to delete.
  expect(await s.addModels(file)).toMatchObject([{ id: 'small', specId: 'small' }])
  await s.removeModel('small', true)
  expect(existsSync(file)).toBe(true)
  rmSync(path.dirname(file), { recursive: true })
  await s.download({ modelId: 'small' }, path.join(base, 'models'))
  await done(s, 'small')
  put('../models/small/notes.txt', 'mine')
  await s.removeModel('small', true)
  expect(readdirSync(path.dirname(file))).toEqual(['notes.txt'])
  await expect(s.removeModel('small', true)).rejects.toThrow(/not in the list/)
})
it('tells downloaded models from those of the user', async () => {
  const s = await shelf()
  await s.download({ modelId: 'small' }, path.join(base, 'models'))
  await done(s, 'small')
  expect(s.models()).toMatchObject([{ id: 'small', downloaded: true }])
  const file = s.models()[0]!.files[0]!.path
  // Adding the same file by hand doesn't change who brought it.
  expect(await s.addModels(file)).toMatchObject([{ id: 'small', downloaded: true }])
  expect(await s.addModels(put('mine.gguf', model('Mine')))).toMatchObject([{ name: 'Mine', downloaded: false }])
  expect((await shelf()).models().map((m) => m.downloaded)).toEqual([true, false])
})
it('counts a download that found all its files already there as the user\'s', async () => {
  put('../models/small/small.gguf', model()); put('../models/small/mmproj-F16.gguf', vision)
  const s = await shelf()
  await s.download({ modelId: 'small' }, path.join(base, 'models'))
  await done(s, 'small')
  expect(s.models()).toMatchObject([{ id: 'small', downloaded: false }])
  expect(server.seen).toEqual([])
})
it('does not delete a file that has taken the place of the downloaded one', async () => {
  const s = await shelf()
  await s.download({ modelId: 'small' }, path.join(base, 'models'))
  await done(s, 'small')
  const file = s.models()[0]!.files[0]!.path
  writeFileSync(file, 'something else')
  await s.removeModel('small', true)
  expect(readFileSync(file, 'utf8')).toBe('something else')
})
it('downloads an engine into the app folder, joined from its archives', async () => {
  const s = await shelf()
  await s.download({ engineId: 'engine-1' }, path.join(base, 'models'))
  await done(s, 'engine-1')
  const folder = path.join(base, 'app', 'engines', 'engine-1')
  expect(s.engines()).toEqual([{ id: 'engine-1', engine: 'llama.cpp', version: 'b1', backend: 'cuda', folder, program: exe }])
  expect(readdirSync(folder).sort()).toEqual([exe, 'cudart.dll', 'ggml-cuda.dll'].sort())
  expect(readdirSync(path.dirname(folder))).toEqual(['engine-1'])
  expect((await shelf()).engines()).toEqual(s.engines())
})
it('reports an engine archive without an engine, and leaves nothing half done', async () => {
  const s = await openShelf(path.join(base, 'app'), { catalog: specs, engineBuilds: () => [{ ...builds()[0]!, files: [server.add('x.zip', makeZip([{ name: 'readme', data: 'hi' }]))] }], downloads: { allowed: server.allowed, freeSpace: async () => 1e12 } })
  open.push(s)
  await s.download({ engineId: 'engine-1' }, base)
  await done(s, 'engine-1')
  expect(s.downloads()[0]).toMatchObject({ state: 'failed', error: expect.stringMatching(/no llama.cpp engine/) })
  expect(s.engines()).toEqual([])
  expect(readdirSync(path.join(base, 'app', 'engines'))).toEqual(['engine-1.download'])
  s.cancel('engine-1')
  await until(() => readdirSync(path.join(base, 'app', 'engines')).length === 0)
})
it('cancels a model without leaving anything', async () => {
  const s = await shelf()
  server.special.set('/mmproj-F16.gguf', half(vision, 10, 'hang'))
  await s.download({ modelId: 'small' }, path.join(base, 'models'))
  await until(() => existsSync(path.join(base, 'models', 'small', 'mmproj-F16.gguf.partial')))
  s.cancel('small')
  await until(() => !existsSync(path.join(base, 'models')) || !existsSync(path.join(base, 'models', 'small')))
  expect(s.models()).toEqual([])
})
it('refuses unknown or unclear orders', async () => {
  const s = await shelf()
  for (const what of [{}, { modelId: 'small', engineId: 'engine-1' }, { modelId: 'x' }, { engineId: 'x' }]) await expect(s.download(what, base)).rejects.toThrow()
  await expect(s.download({ modelId: 'small' }, 'relative')).rejects.toThrow()
})

it('adds a folder of the user without touching it', async () => {
  put('one/a-Q4_K_M.gguf', model('Model A')); put('one/mmproj-model.gguf', vision)
  put('two/beta-Q4_K_M.gguf', model('Model B')); put('two/c-Q8_0.gguf', model('Model C')); put('two/mmproj-beta-F16.gguf', vision); put('two/mmproj-unknown.gguf', vision)
  put('two/broken.gguf', 'no'); put('notes.txt', 'mine')
  const before = listing(mine)
  const s = await shelf()
  const added = await s.addModels(mine)
  expect(added.map((m) => [m.name, m.files.map((f) => path.basename(f.path))])).toEqual([['Model A', ['a-Q4_K_M.gguf', 'mmproj-model.gguf']], ['Model B', ['beta-Q4_K_M.gguf', 'mmproj-beta-F16.gguf']], ['Model C', ['c-Q8_0.gguf']]])
  expect(new Set(added.map((m) => m.id)).size).toBe(3)
  expect(added.every((m) => m.specId === null)).toBe(true)
  expect(await s.addModels(mine)).toEqual(added)
  expect(s.models().length).toBe(3)
  for (const m of added) await s.removeModel(m.id, true)
  expect(listing(mine)).toEqual(before)
})
it('adds one file with its helper, and only that one', async () => {
  put('b-Q4_K_M.gguf', model('Model B')); put('mmproj-b.gguf', vision)
  const c = put('c-Q8_0.gguf', model('Model C'))
  const s = await shelf()
  expect((await s.addModels(c)).map((m) => m.name)).toEqual(['Model C'])
  await expect(s.addModels(path.join(mine, 'mmproj-b.gguf'))).rejects.toThrow(/only a helper/)
})
it('hides a model while its disk is away', async () => {
  const f = put('a.gguf', model())
  const s = await shelf()
  await s.addModels(f)
  rmSync(f)
  expect(s.models()).toEqual([])
  put('a.gguf', model())
  expect(s.models().length).toBe(1)
})
it('says plainly why something can\'t be added', async () => {
  const s = await shelf()
  await expect(s.addModels(path.join(mine, 'nothing'))).rejects.toThrow(/not found/)
  await expect(s.addModels(put('x.txt', 'x'))).rejects.toThrow(/end in .gguf/)
  await expect(s.addModels('relative')).rejects.toThrow(/full path/)
  await expect(s.addModels(mine)).rejects.toThrow(/no model in this folder/)
  await expect(s.addModels(put('bad.gguf', 'no'))).rejects.toThrow()
  await expect(s.addEngine(mine)).rejects.toThrow(/no llama.cpp engine/)
  put(exe, 'x')
  await expect(s.addEngine(mine)).rejects.toThrow(/libraries are not next to it/)
})
it('recognises an engine by its files', async () => {
  put(`llama-b13689/build/bin/${exe}`, 'x'); put('llama-b13689/build/bin/ggml-vulkan.dll', 'x'); put('llama-b13689/build/bin/ggml-cpu-x64.dll', 'x')
  const s = await shelf()
  const e = await s.addEngine(path.join(mine, 'llama-b13689'))
  expect(e).toMatchObject({ engine: 'llama.cpp', version: 'b13689', backend: 'vulkan', program: path.join('build', 'bin', exe) })
  expect(await s.addEngine(path.join(mine, 'llama-b13689'))).toEqual(e)
  // The list now also says which model families each llama.cpp engine knows.
  expect(s.engines()).toEqual([{ ...e, families: baselineFamilies() }])
})
it('tells ik_llama.cpp from llama.cpp by its one library', async () => {
  for (const n of [exe, 'ggml.dll', 'llama.dll', 'cublas64_13.dll']) put(`ik_llama-main-b6089-6d081a1/${n}`, 'x')
  for (const n of [exe, 'ggml.dll', 'llama-sweep-bench.exe']) put(`mine-b6000/bin/${n}`, 'x')
  for (const n of [exe, 'ggml.dll', 'llama.dll']) put(`llama-b3000/${n}`, 'x')
  for (const n of [exe, 'ggml.dll', 'ggml-base.dll', 'ggml-cuda.dll']) put(`ik_llama-but-not/${n}`, 'x')
  const s = await shelf(), add = (n: string) => s.addEngine(path.join(mine, n))
  expect(await add('ik_llama-main-b6089-6d081a1')).toMatchObject({ engine: 'ik_llama.cpp', version: 'b6089', backend: 'cuda', program: exe })
  expect(await add('mine-b6000')).toMatchObject({ engine: 'ik_llama.cpp', version: 'b6000', backend: 'cpu', program: path.join('bin', exe) })
  // One library alone is also what llama.cpp had years ago. That one is too old for the app.
  await expect(add('llama-b3000')).rejects.toThrow(/libraries are not next to it/)
  expect(await add('ik_llama-but-not')).toMatchObject({ engine: 'llama.cpp', backend: 'cuda' })
})
it('starts empty with a damaged list', async () => {
  mkdirSync(path.join(base, 'app'))
  for (const text of ['{"mod', '[]', '{"models":[null,{"id":"x"}],"engines":[3]}']) {
    writeFileSync(path.join(base, 'app', 'library.json'), text)
    const s = await shelf()
    expect([s.models(), s.engines()]).toEqual([[], []])
  }
})

const REAL = process.env.APP_TEST_MODELS
it.skipIf(!REAL)('recognises the real files as models from the store', async () => {
  const s = await openShelf(path.join(base, 'app'))
  open.push(s)
  const added = await s.addModels(REAL!)
  expect(added.map((m) => m.id).sort()).toEqual(['gemma-4-12b', 'qwen3.5-4b', 'qwen4-35b'])
  for (const m of added) {
    const spec = s.catalog().find((x) => x.id === m.specId)!
    expect(m.facts).toMatchObject({ layout: spec.layout, kvBytesPerToken: spec.kvBytesPerToken, kvFixedBytes: spec.kvFixedBytes, contextMax: spec.contextMax, quant: spec.quant })
  }
}, 60_000)
