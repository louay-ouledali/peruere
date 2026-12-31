import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { Answer } from '../../src/engine/engine.ts'
import { LocalModels, turnsOf, type LocalOptions } from '../../src/server/local.ts'

const open: { close(): unknown }[] = []
afterEach(async () => { for (const l of open.splice(0)) await l.close() })
const free = (): Promise<number> => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => ok(port)) }) })
const answer = (more: Partial<Answer> = {}): Answer => ({ text: 'Hello', thinking: '', calls: [], cut: false, stats: { readTokens: 3, cachedTokens: 1, writtenTokens: 2, readPerSecond: 1, writePerSecond: 1, seconds: 1 }, ...more })
const make = async (more: Partial<LocalOptions> = {}): Promise<{ local: LocalModels; key: string; port: number; post: (b: unknown, headers?: Record<string, string>) => Promise<Response>; kept: () => unknown }> => {
  let kept: never | null = null
  const local = new LocalModels({ read: () => kept, write: (k) => { kept = structuredClone(k) as never }, onChange: () => {}, models: () => [{ id: 'm1', name: 'Small', at: '2026-01-01' }], ask: async (_, __, ___, ____, _____, onDelta) => { onDelta({ text: 'Hel' }); onDelta({ text: 'lo' }); return answer() }, ...more }), port = await free()
  open.push(local)
  expect(local.get().on).toBe(false)
  const { newKey: key = '' } = await local.set({ on: true, port })
  return { local, key, port, kept: () => kept, post: (b, headers = {}) => fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${key}`, ...headers }, body: JSON.stringify(b) }) }
}
const ask = { model: 'm1', messages: [{ role: 'user', content: 'Hi' }] }

describe('the models for other programs', () => {
  it('needs the key, keeps only its mark, and refuses pages', async () => {
    const x = await make(); expect(JSON.stringify(x.kept())).not.toContain(x.key)
    expect((await x.post(ask, { authorization: 'Bearer wrong' })).status).toBe(401); expect((await x.post(ask, { origin: 'https://example.com' })).status).toBe(403)
    const { newKey } = x.local.key(); expect((await x.post(ask)).status).toBe(401); expect((await x.post(ask, { authorization: `Bearer ${newKey}` })).status).toBe(200)
  })
  it('answers whole and in pieces', async () => {
    const x = await make(); expect(await (await x.post(ask)).json()).toMatchObject({ object: 'chat.completion', choices: [{ message: { content: 'Hello' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 2 } })
    const text = await (await x.post({ ...ask, stream: true })).text(); expect(text).toContain('"content":"Hel"'); expect(text.trim().endsWith('data: [DONE]')).toBe(true)
    expect((await x.post({ ...ask, model: 'other' })).status).toBe(404)
  })
  it('gives calls of tools back to the program and never runs one', async () => {
    const x = await make({ ask: async () => answer({ text: '', calls: [{ id: 'c', tool: 'shop', input: '{"a":1}' }] }) }); expect(await (await x.post(ask)).json()).toMatchObject({ choices: [{ message: { content: null, tool_calls: [{ function: { name: 'shop', arguments: '{"a":1}' } }] }, finish_reason: 'tool_calls' }] })
  })
  it('says when the number is taken, and is gone when it is off', async () => {
    const x = await make(), y = await make(); const d = await y.local.set({ port: x.port }); expect(d.problem).toContain('Another program'); await x.local.set({ on: false }); await expect(x.post(ask)).rejects.toThrow()
  })
  it('puts all orders of a program in front, as one', () => { expect(turnsOf([{ role: 'system', content: 'A' }, { role: 'user', content: 'Hi' }, { role: 'developer', content: 'B' }])).toEqual([{ role: 'system', content: 'A\n\nB' }, { role: 'user', content: 'Hi' }]) })
  it('fetches no picture from the web', () => { expect(() => turnsOf([{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'http://192.168.0.1/a.png' } }] }])).toThrow('as data'); expect(turnsOf([{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] }])[0]!.pictures).toHaveLength(1) })
})
