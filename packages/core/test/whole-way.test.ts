import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { EngineBuild, ModelSpec } from '@app/shared'
import { Engine } from '../src/engine/engine.ts'
import { Service } from '../src/service.ts'
import { openShelf } from '../src/store/index.ts'
import { catalog } from '../src/store/catalog.ts'
import { engineBuilds } from '../src/store/engines.ts'
import { dayWords } from '../src/util/text.ts'
import { localServer, until } from './store/local-server.ts'
import { makeZip } from './store/make-archive.ts'
import { makeModel } from './store/make-gguf.ts'
import { LAPTOP } from './tuning/samples.ts'

const FAKE = join(import.meta.dirname, 'fake-engine.mjs')
let folder: string, server: Awaited<ReturnType<typeof localServer>>, closing: (() => Promise<void>)[]
beforeEach(async () => { folder = mkdtempSync(join(tmpdir(), 'whole-')); server = await localServer(); closing = [] })
afterEach(async () => { for (const c of closing) await c(); await server.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

/** The real service with the real store. Only the internet and the engine program are replaced. */
async function open() {
  const weights = makeModel('llama', 2, { 'attention.head_count': 2, embedding_length: 8 }, () => ({ 'attn_q.weight': [8, 8], 'attn_k.weight': [8, 8], 'attn_v.weight': [8, 8] }))
  const specs = (): ModelSpec[] => [{ ...catalog()[0]!, id: 'small', name: 'Small', files: [{ ...server.add('small.gguf', weights), role: 'weights' }] }]
  const builds = (): EngineBuild[] => engineBuilds().filter((b) => b.os === 'windows' && b.arch === 'x64').map((b) => ({ ...b, files: [server.add(`${b.id}.zip`, makeZip([{ name: process.platform === 'win32' ? 'llama-server.exe' : 'llama-server', data: 'x', mode: 0o100755 }, { name: `ggml-${b.backend}.dll`, data: 'x' }]))] }))
  const shelf = await openShelf(join(folder, 'store'), { catalog: specs, engineBuilds: builds, downloads: { allowed: server.allowed, freeSpace: async () => 1e12, retryMs: [5] } })
  const service = new Service({ folder, version: '0', shelf, readHardware: async () => ({ ...LAPTOP, gpus: LAPTOP.gpus.map((g) => (g.vendor === 'nvidia' ? { ...g, driver: '621.40' } : g)) }), engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })) })
  service.preferences.set({ modelsFolder: join(folder, 'models') })
  let closed = false
  const close = async (): Promise<void> => { if (!closed) { closed = true; await shelf.close(); await service.close() } }
  closing.push(close)
  return { service, shelf, close }
}

it('goes from an empty computer to an answer, and brings the engine along', async () => {
  const { service, shelf, close } = await open()
  const ask = service.handlers
  expect(await ask['models.installed'](undefined)).toEqual([])
  const [main] = await ask['tuning.suggest']({ patience: 'balanced' })
  expect(main).toMatchObject({ specId: 'small', role: 'default', preselected: true })
  await ask['downloads.start']({ modelId: main!.specId })
  await until(() => shelf.downloads().length === 2 && shelf.downloads().every((d) => d.state === 'done'))
  expect((await ask['engines.available'](undefined)).installed).toMatchObject([{ backend: 'cuda', version: 'b13689' }])
  const s = await ask['sessions.create']({ kind: 'chat' })
  expect(s.modelId).toBe('small')
  await ask['chat.send']({ sessionId: s.id, text: 'Hello' })
  await until(() => service.sessions.get(s.id).state === 'idle')
  expect(service.sessions.messages(s.id)[1]).toMatchObject({ state: 'done', text: expect.stringContaining(`You said: (Today is ${dayWords(new Date())}.)\nHello`) })
  expect(service.sessions.messages(s.id)[0]!.text).toBe('Hello')
  await close()

  // The next day everything is still there, and nothing is downloaded twice.
  const again = await open()
  const before = server.seen.length
  expect(await again.service.handlers['models.installed'](undefined)).toMatchObject([{ id: 'small', downloaded: true }])
  await again.service.handlers['chat.send']({ sessionId: s.id, text: 'Still there?' })
  await until(() => again.service.sessions.get(s.id).state === 'idle')
  expect(again.service.sessions.messages(s.id)).toHaveLength(4)
  expect(server.seen.length).toBe(before)
})
