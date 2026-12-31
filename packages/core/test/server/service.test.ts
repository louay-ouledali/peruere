import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import type { InstalledModel, Push, ServerFrame } from '@app/shared'
import { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import { FOR_APP } from '../../src/phone/allowed.ts'
import { PROTOCOL, serve } from '../../src/server/server.ts'
import type { Shelf } from '../../src/shelf.ts'
import { dayWords } from '../../src/util/text.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs')
let folder: string, service: Service, installed: InstalledModel[]
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }

function shelf(): Shelf {
  return {
    catalog: () => CATALOG, models: () => installed, addModels: async () => installed, removeModel: async (id) => { installed = installed.filter((m) => m.id !== id) },
    engineBuilds: () => [], bestEngine: () => null, engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
}
const start = (): Service => new Service({ folder, version: '0', shelf: shelf(), readHardware: async () => LAPTOP, engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })) })
const settle = async (id: string): Promise<void> => { for (let i = 0; i < 400 && service.sessions.get(id).state !== 'idle'; i++) await new Promise((r) => setTimeout(r, 15)) }

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'service-'))
  writeFileSync(join(folder, 'engine.exe'), '')
  installed = [{ id: 'm1', specId: 'dense-4b', name: 'Small', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' }]
  delete process.env.FAKE_MODE
  service = start()
})
afterEach(async () => { await service.close().catch(() => {}); delete process.env.FAKE_MODE; rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

it('samples the meter only while a connection needs it and wakes on the first reader', () => {
  vi.useFakeTimers()
  const meter = vi.spyOn(service, 'meter'), internal = service.onPush(() => {})
  try {
    vi.advanceTimersByTime(4_000)
    expect(meter).not.toHaveBeenCalled()
    const window = service.onPush(() => {}, true), phone = service.onPush(() => {}, true)
    expect(meter).toHaveBeenCalledTimes(1)
    window(); window()
    vi.advanceTimersByTime(2_000)
    expect(meter).toHaveBeenCalledTimes(2)
    phone()
    vi.advanceTimersByTime(4_000)
    expect(meter).toHaveBeenCalledTimes(2)
    service.onPush(() => {}, true)()
    expect(meter).toHaveBeenCalledTimes(3)
  } finally { internal(); meter.mockRestore(); vi.useRealTimers() }
})

describe('chat', () => {
  it('loads the model, answers, and keeps everything after a restart', async () => {
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' })
    let live = ''
    service.onPush((topic, data) => { if (topic === 'answer.delta') live += (data as Push['answer.delta']).text ?? '' })
    await service.handlers['chat.send']({ sessionId: s.id, text: 'Hello there' })
    await settle(s.id)
    const [q, a] = service.sessions.messages(s.id)
    expect(q).toMatchObject({ role: 'user', text: 'Hello there' })
    expect(a).toMatchObject({ role: 'assistant', state: 'done', text: `You said: (Today is ${dayWords(new Date(q!.at!))}.)\nHello there (2 messages, effort low, é🙂)`, thinking: 'Hmm. ' })
    // The line about the day is only for the model. Nobody finds a chat by it, unless the model says it.
    expect(service.log.ofSession(s.id).filter((e) => e.type === 'message.user').map((e) => (e.type === 'message.user' ? e.text : ''))).toEqual(['Hello there'])
    expect(live).toBe(a!.text)
    expect(service.sessions.get(s.id).title).toBe('Hello there')
    const kept = service.sessions.messages(s.id)
    await service.close()
    service = start()
    expect(service.sessions.messages(s.id)).toEqual(kept)
  })
  it('stops on request and keeps the words written so far', async () => {
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' })
    service.onPush((topic) => { if (topic === 'answer.delta') setTimeout(() => service.chat.stop(s.id), 60) })
    await service.handlers['chat.send']({ sessionId: s.id, text: 'a long one' })
    await settle(s.id)
    const a = service.sessions.messages(s.id)[1]!
    expect(a.state).toBe('stopped')
    expect(a.text).toMatch(/^w0 /)
    expect(a.text.length).toBeLessThan(1_800)
  })
  it('survives a crash of the engine, says so, and works again with the next message', async () => {
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' })
    await service.handlers['chat.send']({ sessionId: s.id, text: 'crash please' })
    await settle(s.id)
    expect(service.sessions.messages(s.id)[1]).toMatchObject({ state: 'failed' })
    for (let i = 0; i < 100 && service.engine.status.state !== 'failed'; i++) await new Promise((r) => setTimeout(r, 10))
    expect(service.engine.status.state).toBe('failed')
    const other = service.sessions.create({ kind: 'chat', modelId: 'm1' })
    await service.handlers['chat.send']({ sessionId: other.id, text: 'still there?' })
    await settle(other.id)
    expect(service.sessions.messages(other.id)[1]).toMatchObject({ state: 'done' })
  })
  it('explains a model that does not fit in words a person can use', async () => {
    process.env.FAKE_MODE = 'no-memory'
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' })
    await service.handlers['chat.send']({ sessionId: s.id, text: 'hi' })
    await settle(s.id)
    expect(service.sessions.messages(s.id)[1]!.error).toBe('The model did not fit in memory. Choose a smaller window or model, or close other programs.')
  })
  it('keeps the conversation at 8 bits, and whole where the engine can\'t', async () => {
    const run = async () => { const s = service.sessions.create({ kind: 'chat', modelId: 'm1' }); await service.handlers['chat.send']({ sessionId: s.id, text: 'hi' }); await settle(s.id); return service.sessions.messages(s.id)[1]!.state }
    expect(await run()).toBe('done'); expect(service.engine.status.fit!.tuning.kvPrecision).toBe('q8')
    await service.engine.stop(); process.env.FAKE_MODE = 'no-bits'
    expect(await run()).toBe('done'); expect(service.engine.status.fit!.tuning.kvPrecision).toBe('f16')
  })
  it('answers two sessions one after the other', async () => {
    const [a, b] = [service.sessions.create({ kind: 'chat', modelId: 'm1' }), service.sessions.create({ kind: 'chat', modelId: 'm1' })]
    await Promise.all([service.handlers['chat.send']({ sessionId: a.id, text: 'one' }), service.handlers['chat.send']({ sessionId: b.id, text: 'two' })])
    await expect(service.handlers['chat.send']({ sessionId: a.id, text: 'again' })).rejects.toThrow(/still answering/)
    await settle(a.id); await settle(b.id)
    expect(service.sessions.messages(a.id)[1]!.text).toContain('one')
    expect(service.sessions.messages(b.id)[1]!.text).toContain('two')
  })
  it('writes notes when the window is full, and keeps the newest messages word for word', async () => {
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' })
    await service.handlers['sessions.update']({ id: s.id, contextTokens: 8_192 })
    for (let i = 0; i < 12; i++) { service.log.append(s.id, { type: 'message.user', messageId: `u${i}`, text: 'word '.repeat(1_000), from: 'window' }); service.log.append(s.id, { type: 'answer.started', messageId: `a${i}`, modelId: 'm1', effort: 'low' }); service.log.append(s.id, { type: 'answer.done', messageId: `a${i}`, text: 'ok', thinking: '', stats: { readTokens: 0, cachedTokens: 0, writtenTokens: 0, readPerSecond: 0, writePerSecond: 0, seconds: 0 } }) }
    await service.handlers['chat.send']({ sessionId: s.id, text: 'newest' })
    await settle(s.id)
    const a = service.sessions.messages(s.id).at(-1)!
    expect(a.notes).toEqual([{ step: 0, text: 'NOTES: keep going.' }])
    // The model got the instructions, the notes, the end of the conversation and the new message.
    expect(a.text).toContain('newest (4 messages')
    expect(service.sessions.messages(s.id)).toHaveLength(26)
    expect(a.stats!.readTokens).toBeLessThanOrEqual(8_192 * 0.75)
  })
  it('a deleted session does not come back when its answer ends', async () => {
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' })
    await service.handlers['chat.send']({ sessionId: s.id, text: 'a long one' })
    await new Promise((r) => setTimeout(r, 400))
    await service.handlers['sessions.delete']({ id: s.id })
    await new Promise((r) => setTimeout(r, 200))
    expect(service.sessions.list()).toEqual([])
  })
})

describe('locks hold outside the window too', () => {
  it('refuses a combination that cannot work, with the reason', async () => {
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' })
    await service.handlers['sessions.update']({ id: s.id, contextTokens: 8_192 })
    await expect(service.handlers['sessions.update']({ id: s.id, effort: 'max' })).rejects.toThrow(/thinking alone can fill/)
  })
})

describe('how much a new session may do', () => {
  it('begins as the settings say, and in a folder that is known as it was there last', async () => {
    const make = (folder: string): Promise<{ id: string; permission: string }> => service.handlers['sessions.create']({ kind: 'work', modelId: 'm1', folder }) as Promise<{ id: string; permission: string }>
    const one = mkdtempSync(join(tmpdir(), 'app-asks-')), two = mkdtempSync(join(tmpdir(), 'app-asks-'))
    const s = await make(one)
    expect(s.permission).toBe('ask-risky')
    const kept = service.handlers['settings.get']()
    await service.handlers['settings.set']({ asks: { ...(await kept).asks, work: 'read-only' } })
    expect((await make(two)).permission).toBe('read-only')
    expect((await make(one)).permission).toBe('ask-risky')
    await service.handlers['settings.set']({ asks: { work: null } })
    expect((await make(mkdtempSync(join(tmpdir(), 'app-asks-')))).permission).toBe('ask-risky')
  })
})

describe('a session follows its model', () => {
  it('moves to an effort the new model has, and to a window that is open', async () => {
    installed = [...installed, { ...installed[0]!, id: 'simple', specId: null, facts: { ...facts, contextMax: 16_384, layers: 20, paramsB: 1 } }]
    const s = await service.handlers['sessions.create']({ kind: 'chat', modelId: 'm1' })
    expect(s).toMatchObject({ effort: 'low', contextTokens: 32_768 })
    expect(await service.handlers['sessions.update']({ id: s.id, modelId: 'simple' })).toMatchObject({ modelId: 'simple', effort: 'short', contextTokens: 16_384 })
  })
})

describe('server', () => {
  const connect = (port: number, protocols: string[], headers: Record<string, string> = {}): Promise<WebSocket> => new Promise((resolve, reject) => { const ws = new WebSocket(`ws://127.0.0.1:${port}`, protocols, { headers }); ws.on('open', () => resolve(ws)); ws.on('error', reject) })
  const ask = (ws: WebSocket, frame: unknown): Promise<ServerFrame> => new Promise((resolve) => { const on = (d: unknown): void => { const f = JSON.parse(String(d)) as ServerFrame; if ('id' in f) { ws.off('message', on); resolve(f) } }; ws.on('message', on); ws.send(typeof frame === 'string' ? frame : JSON.stringify(frame)) })
  it('opens only with the key, from this computer, and never for a web page', async () => {
    const s = await serve(service)
    try {
      const good = [PROTOCOL, `key.${s.key}`]
      await expect(connect(s.port, [PROTOCOL])).rejects.toThrow(/403/)
      await expect(connect(s.port, [PROTOCOL, `key.${'0'.repeat(64)}`])).rejects.toThrow(/403/)
      await expect(connect(s.port, good, { origin: 'https://evil.example' })).rejects.toThrow(/403/)
      await expect(connect(s.port, good, { host: 'evil.example' })).rejects.toThrow(/403/)
      const ws = await connect(s.port, good)
      expect(await ask(ws, { id: 1, method: 'app.info' })).toMatchObject({ id: 1, ok: true, result: { version: '0' } })
      ws.close()
    } finally { await s.close() }
  })
  it('lets a desktop line release its project watch and leaves the other line subscribed', async () => {
    const s = await serve(service), chat = service.sessions.create({ kind: 'work', folder })
    try {
      expect(FOR_APP['work.watch']).toBeUndefined()
      const protocols = [PROTOCOL, `key.${s.key}`]
      const one = await connect(s.port, protocols), two = await connect(s.port, protocols)
      const watch = (ws: WebSocket, sessionId: string | null) => ask(ws, { id: 1, method: 'work.watch', params: { sessionId } })
      expect(await watch(one, chat.id)).toMatchObject({ ok: true, result: { folder } })
      expect(await watch(two, chat.id)).toMatchObject({ ok: true, result: { folder } })
      expect(await watch(one, null)).toMatchObject({ ok: true, result: null })
      const news = new Promise<void>((done) => two.on('message', (raw) => {
        if ((JSON.parse(String(raw)) as ServerFrame & { topic?: string }).topic === 'work.here') done()
      }))
      let heard = false
      one.on('message', (raw) => { if ((JSON.parse(String(raw)) as ServerFrame & { topic?: string }).topic === 'work.here') heard = true })
      const here = await service.handlers['work.here']({ sessionId: chat.id })
      service.push('work.here', { sessionId: chat.id, ...here })
      await news
      await ask(one, { id: 2, method: 'app.info' })
      expect(heard).toBe(false)
    } finally { await s.close() }
  })
  it('refuses broken, unknown and unsafe requests without falling over', async () => {
    const s = await serve(service)
    try {
      const ws = await connect(s.port, [PROTOCOL, `key.${s.key}`])
      expect(await ask(ws, 'not json')).toMatchObject({ ok: false })
      expect(await ask(ws, { id: 2, method: 'constructor' })).toMatchObject({ id: 2, ok: false, error: 'Unknown request.' })
      expect(await ask(ws, { id: 3, method: 'settings.set', params: { patience: 'never' } })).toMatchObject({ id: 3, ok: false })
      expect(await ask(ws, { id: 4, method: 'settings.set', params: { surprise: 1 } })).toMatchObject({ id: 4, ok: false })
      expect(await ask(ws, { id: 5, method: 'settings.set', params: { level: 'vibe' } })).toMatchObject({ id: 5, ok: true, result: { level: 'vibe' } })
      expect(await ask(ws, { id: 6, method: 'sessions.messages', params: { id: 'nope' } })).toMatchObject({ id: 6, ok: false, error: 'This chat no longer exists.' })
      ws.close()
    } finally { await s.close() }
  })
})

it('leaves no engine behind when it closes', async () => {
  await service.handlers['engine.start']({ modelId: 'm1' })
  const pid = service.engine.pid!
  expect(pid).toBeGreaterThan(0)
  await service.close()
  expect(() => process.kill(pid, 0)).toThrow()
  expect(existsSync(join(folder, 'engine.log'))).toBe(true)
  service = start()
})
