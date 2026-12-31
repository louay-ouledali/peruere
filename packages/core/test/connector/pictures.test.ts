import { afterEach, expect, it } from 'vitest'
import type { ConnectionKind } from '@app/shared'
import { claude } from '../../src/connector/claude.ts'
import { completions } from '../../src/connector/completions.ts'
import { ollama } from '../../src/connector/ollama.ts'
import { responses } from '../../src/connector/responses.ts'
import { Keep, type Access, type Ask, type Wire } from '../../src/connector/wire.ts'
import type { Turn } from '../../src/engine/engine.ts'
import { fakeProvider, type Route } from './fake-provider.ts'

let close: () => Promise<void> = async () => {}
afterEach(() => close())

const turns: Turn[] = [
  { role: 'system', content: 'Rules' }, { role: 'user', content: 'Look' },
  { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'picture', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: 'c1', content: 'The picture follows.' },
  { role: 'user', content: 'This is it', pictures: [{ type: 'image/png', data: 'QUJD' }] },
]
/** Sends the same conversation the way each provider wants it, and gives back what arrived. */
async function sent(wire: Wire, kind: ConnectionKind, path: string, answer: Route) {
  const p = await fakeProvider({ [path]: answer })
  close = p.close
  const at = { kind, name: 'Test', address: p.origin, key: 'k', here: false } as unknown as Access
  const ask = { model: { name: 'm', label: 'm', contextMax: 9_999, levels: {}, tools: true, pictures: true, price: null, outputMax: null }, turns, effort: 'off', extras: {}, window: 9_999, limit: 500, keep: new Keep(), sessionId: 's', idleMinutes: 5 } as unknown as Ask
  expect((await wire.chat(at, ask, () => {}, new AbortController().signal)).text).toBe('A box')
  return p.chats(path)[0]!
}

it('shows a picture to a model that speaks the OpenAI language', async () => {
  const b = await sent(completions, 'custom', '/chat/completions', () => ({ sse: [{ choices: [{ delta: { content: 'A box' }, finish_reason: 'stop' }] }, 'data: [DONE]'] }))
  expect(b.messages.at(-1)).toEqual({ role: 'user', content: [{ type: 'text', text: 'This is it' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }] })
  expect(b.messages[1]).toEqual({ role: 'user', content: 'Look' })
})
it('shows it to Claude, in the same message as the result of the tool', async () => {
  const b = await sent(claude, 'anthropic', '/v1/messages', () => ({ sse: [{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'A box' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: {} }, { type: 'message_stop' }] }))
  expect(b.messages.at(-1)).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'The picture follows.' }, { type: 'text', text: 'This is it' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } }] })
})
it('shows it to a model at Ollama', async () => {
  const b = await sent(ollama, 'ollama', '/api/chat', () => ({ lines: [{ message: { content: 'A box' }, done: true, done_reason: 'stop' }] }))
  expect(b.messages.at(-1)).toEqual({ role: 'user', content: 'This is it', images: ['QUJD'] })
})
it('shows it to OpenAI', async () => {
  const b = await sent(responses, 'openai', '/responses', () => ({ sse: [{ type: 'response.output_text.delta', delta: 'A box' }, { type: 'response.completed', response: {} }] }))
  expect(b.input.at(-1)).toEqual({ role: 'user', content: [{ type: 'input_text', text: 'This is it' }, { type: 'input_image', image_url: 'data:image/png;base64,QUJD' }] })
})
it('knows which models can see', async () => {
  const list = async (wire: Wire, kind: ConnectionKind, routes: Record<string, Route>) => {
    await close()
    const p = await fakeProvider(routes); close = p.close
    return Object.fromEntries((await wire.models({ kind, name: 'Test', address: p.origin, key: 'k', here: true } as unknown as Access)).map((m) => [m.name, m.pictures]))
  }
  expect(await list(completions, 'openrouter', { '/key': () => ({ json: { data: {} } }), '/models': () => ({ json: { data: [{ id: 'a', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } }, { id: 'b', architecture: { input_modalities: ['text'], output_modalities: ['text'] } }] } }) })).toEqual({ a: true, b: false })
  expect(await list(claude, 'anthropic', { '/v1/models': () => ({ json: { data: [{ id: 'a', capabilities: { image_input: { supported: true } } }, { id: 'b' }] } }) })).toEqual({ a: true, b: false })
  expect(await list(ollama, 'ollama', { '/api/tags': () => ({ json: { models: [{ name: 'a' }, { name: 'b' }] } }), '/api/show': (b) => ({ json: { capabilities: ['completion', 'tools', ...(b.model === 'a' ? ['vision'] : [])] } }) })).toEqual({ a: true, b: false })
  // A server that says nothing about it is taken for one that can't.
  expect(await list(completions, 'custom', { '/models': () => ({ json: { data: [{ id: 'a' }] } }) })).toEqual({ a: false })
})
