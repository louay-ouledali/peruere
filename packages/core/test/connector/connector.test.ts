import { createHash, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConnectionKind, EngineStatus, Push, Session } from '@app/shared'
import type { Engine } from '../../src/engine/engine.ts'
import { makeCertificate, makeKey } from '../../src/phone/certificate.ts'
import { Service } from '../../src/service.ts'
import { openShelf } from '../../src/store/index.ts'
import { until } from '../store/local-server.ts'
import { LAPTOP } from '../tuning/samples.ts'
import { fakeProvider, type Route } from './fake-provider.ts'

const KEY = 'test-key-1234567890'
let folder: string, project: string, closing: (() => Promise<void>)[]
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'connector-')); project = join(folder, 'project'); mkdirSync(project); writeFileSync(join(project, 'note.txt'), 'The code word is saffron.\n'); closing = [] })
afterEach(async () => { for (const c of closing.reverse()) await c(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

/** Counts what the app does with its own engine, without one. */
function noEngine() {
  const did: string[] = []
  const status: EngineStatus = { state: 'ready', modelId: 'own', contextTokens: 8_192, backend: null, fit: null }
  return { did, engine: { status, onChange: () => {}, pid: null, ram: () => 0, serves: () => true, stop: async () => { did.push('stop'); status.state = 'stopped' }, count: async () => 10, chat: async () => ({ text: 'own', thinking: '', calls: [], cut: false, stats: { readTokens: 10, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 } }) } as unknown as Engine }
}
async function open(addresses: Partial<Record<ConnectionKind, string>> = {}) {
  const shelf = await openShelf(join(folder, 'store'), { catalog: () => [], engineBuilds: () => [] })
  const { did, engine } = noEngine()
  const service = new Service({ folder: join(folder, 'data'), version: '0', shelf, engine, readHardware: async () => LAPTOP, addresses })
  let closed = false
  const close = async (): Promise<void> => { if (!closed) { closed = true; await shelf.close(); await service.close() } }
  closing.push(close)
  return { service, ask: service.handlers, did, close }
}
async function provider(routes: Record<string, Route>) { const p = await fakeProvider(routes); closing.push(p.close); return p }
/** Sends a message and waits for the whole answer. */
async function say(service: Service, s: Session, text: string) {
  await service.handlers['chat.send']({ sessionId: s.id, text })
  await until(() => service.sessions.get(s.id).state === 'idle')
  return service.sessions.messages(s.id).at(-1)!
}
const code = async (service: Service, modelId: string, effort: Session['effort'] = 'high'): Promise<Session> => {
  const s = await service.handlers['sessions.create']({ kind: 'work', folder: project, modelId })
  return service.handlers['sessions.update']({ id: s.id, permission: 'free-in-folder', effort })
}
const READ = JSON.stringify({ path: 'note.txt' })

it('shows company queue numbers only while a chat is waiting and marks scheduled requests', async () => {
  const key = makeKey(), cert = makeCertificate('127.0.0.1', 'Test company', key)
  const pin = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('hex')
  const waiting: { response: ServerResponse; by: string | string[] | undefined }[] = []
  const server = createServer({ cert, key }, (req, res) => {
    req.resume()
    if (req.url === '/join') { res.end(JSON.stringify({ key: 'a'.repeat(64) })); return }
    if (req.url === '/v1/models') { res.end(JSON.stringify({ data: [{ id: 'madeup' }] })); return }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(': waiting 2\n\n')
    waiting.push({ response: res, by: req.headers['x-peruere-by'] })
  })
  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  closing.push(() => new Promise((resolve) => {
    for (const { response } of waiting) response.destroy()
    server.close(() => resolve())
  }))
  await listening
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a TCP address.')
  const { service, ask } = await open()
  await ask['connections.join']({ line: `peruere-join:https://127.0.0.1:${address.port}#${'A'.repeat(20)}#${pin}` })
  const end = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
  for (const [index, from] of (['window', 'schedule'] as const).entries()) {
    const s = await ask['sessions.create']({ kind: 'chat', modelId: '@company/madeup' })
    await ask['sessions.update']({ id: s.id, title: 'Company queue test' })
    const { messageId } = await service.say(s.id, 'Say hello.', from)
    await until(() => service.sessions.get(s.id).before === 2)
    const { response, by } = waiting[index]!
    expect(by).toBe(from === 'schedule' ? 'bot' : undefined)
    expect(service.sessions.get(s.id).waits).toBe(true)
    response.write('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n')
    await until(() => service.sessions.get(s.id).before === undefined)
    expect(service.sessions.get(s.id)).toMatchObject({ state: 'answering' })
    expect(service.sessions.get(s.id).waits).toBeUndefined()
    response.end(': waiting 9\n\n' + end)
    await until(() => service.sessions.get(s.id).state === 'idle')
    expect(service.sessions.messages(s.id).find((m) => m.id === messageId)).toMatchObject({ text: 'Hello' })
    expect(JSON.stringify(service.log.ofSession(s.id))).not.toMatch(/"before":2|waiting 2/)
  }
})

describe('Ollama', () => {
  const show = (over: object = {}) => ({ json: { capabilities: ['completion', 'tools', 'thinking'], thinking: { values: [false, 'low', 'medium', 'high'], default: 'medium' }, model_info: { 'general.architecture': 'qwen3', 'general.parameter_count': 8e9, 'qwen3.context_length': 262_144, 'qwen3.block_count': 36, 'qwen3.attention.head_count': 32, 'qwen3.attention.head_count_kv': 8, 'qwen3.embedding_length': 4_096 }, ...over } })
  const local = (more: Record<string, Route> = {}): Record<string, Route> => ({
    '/api/version': () => ({ json: { version: '0.31.0' } }),
    '/api/tags': () => ({ json: { models: [{ name: 'qwen3:8b', size: 5e9 }, { name: 'glm-5.4:cloud', size: 300, remote_model: 'glm-5.4', remote_host: 'https://ollama.com' }, { name: 'embed:latest', size: 1e8, capabilities: ['embedding'] }] } }),
    '/api/show': (b) => (b.model === 'qwen3:8b' ? show() : show({ model_info: { '.context_length': 1_000_000 } })),
    '/api/ps': () => ({ json: { models: [{ name: 'qwen3:8b', size: 6e9, size_vram: 6e9, context_length: 32_768 }] } }),
    '/api/generate': () => ({ json: { done: true } }),
    '/api/balance': () => ({ status: 401, json: { error: 'unauthorized' } }),
    ...more,
  })

  it('an account without credits: says so at the models and in plain words when one is asked', async () => {
    const p = await provider(local({
      '/api/me': () => ({ json: { id: 'x', name: 'someone', email: 'someone@example.com', plan: 'free' } }), '/api/usage': () => ({ json: { totals: { usage_usd: 0 } } }),
      '/api/balance': () => ({ json: { included: { balance_usd: 0, allowance_usd: 0, period: { from: '2026-12-06T00:00:00Z', until: '2027-01-06T00:00:00Z' } }, purchased: { balance_usd: 0 } } }),
      '/api/chat': () => ({ status: 402, json: { error: 'Add usage credits or subscribe and save up to 66%: https://ollama.com/plans (ref: 1)' } }),
    }))
    const { service, ask } = await open(), { connections: [c], models } = await ask['connections.add']({ kind: 'ollama', address: p.origin })
    expect(c).toMatchObject({ account: { signedIn: true, plan: 'free' }, balance: { left: { amount: 0 }, plan: null, limits: [] } }); expect(JSON.stringify(c)).not.toMatch('someone')
    expect(models.map((m) => m.needsCredits)).toEqual([undefined, true])
    const m = await say(service, await code(service, '@ollama/glm-5.4:cloud'), 'Hello')
    expect(m).toMatchObject({ state: 'failed', error: 'This model costs money at Ollama, and your account there has no credits. Add some at ollama.com/plans, or choose another model. Models that run on this computer stay free.' })
  })
  it('without an account: leads to the sign-in, and only to a page of Ollama', async () => {
    let at = 'https://ollama.com/connect?name=x&key=y'
    const p = await provider(local({ '/api/me': () => ({ status: 401, json: { error: 'unauthorized', signin_url: at } }) })), { ask } = await open()
    expect((await ask['connections.add']({ kind: 'ollama', address: p.origin })).connections[0]!.account).toEqual({ signedIn: false, signIn: at })
    at = 'https://elsewhere.example/connect'; expect((await ask['connections.refresh']({ id: 'ollama' })).connections[0]!.account).toEqual({ signedIn: false })
  })
  it('gets a model, tells how far it is, and deletes one', async () => {
    const tags = [{ name: 'qwen3:8b', size: 5e9 }], gone: unknown[] = []
    const p = await provider(local({
      '/api/tags': () => ({ json: { models: tags } }),
      '/api/experimental/model-recommendations': () => ({ json: { recommendations: [{ model: 'qwen3:8b', description: 'Here already', vram_bytes: 6e9 }, { model: 'big:cloud', description: 'Large', context_length: 1_000_000, required_plan: 'pro' }] } }),
      '/api/pull': (b) => (b.model === 'none:1b' ? { lines: [{ status: 'pulling manifest' }, { error: 'pull model manifest: file does not exist' }] } : (tags.push({ name: String(b.model), size: 2e9 }), { lines: [{ status: 'pulling a', digest: 'a', total: 2e9, completed: 5e8 }, { status: 'pulling a', digest: 'a', total: 2e9, completed: 2e9 }, { status: 'success' }] })),
      '/api/delete': (b) => { gone.push(b.model); tags.pop(); return { json: {} } },
    }))
    const { service, ask } = await open(); await ask['connections.add']({ kind: 'ollama', address: p.origin })
    expect(await ask['ollama.offers']({ id: 'ollama' })).toEqual([{ name: 'qwen3:8b', about: 'Here already', cloud: false, contextMax: null, bytes: 6e9, here: true }, { name: 'big:cloud', about: 'Large', cloud: true, contextMax: 1_000_000, bytes: null, here: false }])
    const seen: string[] = []; service.onPush((topic, d) => { if (topic === 'connections') for (const g of (d as Push['connections']).connections[0]?.getting ?? []) seen.push(`${g.name} ${g.bytes} ${g.error ?? ''}`) })
    expect((await ask['ollama.get']({ id: 'ollama', name: 'gemma4:4b' })).connections[0]!.getting).toMatchObject([{ name: 'gemma4:4b' }])
    await vi.waitFor(() => expect(service.connector.list().models.map((m) => m.name)).toContain('gemma4:4b')); expect(service.connector.list().connections[0]!.getting).toEqual([]); expect(seen[0]).toBe('gemma4:4b 500000000 ')
    await ask['ollama.get']({ id: 'ollama', name: 'none:1b' }); await vi.waitFor(() => expect(service.connector.list().connections[0]!.getting).toMatchObject([{ name: 'none:1b', error: 'Ollama has no model called none:1b. Look up its name at ollama.com/library.' }]))
    expect((await ask['ollama.stop']({ id: 'ollama', name: 'none:1b' })).connections[0]!.getting).toEqual([])
    expect((await ask['ollama.drop']({ id: 'ollama', name: 'gemma4:4b' })).models.map((m) => m.name)).toEqual(['qwen3:8b']); expect(gone).toEqual(['gemma4:4b'])
  })
  it('on this computer: finds the models, knows the window, runs a tool and stays free', async () => {
    const p = await provider(local({
      '/api/chat': (_, n) => ({ lines: n === 1
        ? [{ message: { role: 'assistant', content: '', thinking: 'I should look.' }, done: false }, { message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'note.txt' } } }] }, done: false }, { done: true, done_reason: 'stop', prompt_eval_count: 900, prompt_eval_cached_count: 0, prompt_eval_duration: 1e9, eval_count: 20, eval_duration: 5e8 }]
        : [{ message: { role: 'assistant', content: 'It is saf' }, done: false }, { message: { role: 'assistant', content: 'fron.' }, done: false }, { done: true, done_reason: 'stop', prompt_eval_count: 1_000, prompt_eval_cached_count: 900, prompt_eval_duration: 1e8, eval_count: 10, eval_duration: 2e8 }] }),
    }))
    const { service, ask, did } = await open()
    const { connections, models } = await ask['connections.add']({ kind: 'ollama', address: p.origin })
    expect(connections).toMatchObject([{ id: 'ollama', where: 'here', version: '0.31.0', state: 'ok', models: 2, loaded: [{ name: 'qwen3:8b', contextTokens: 32_768 }] }])
    expect(models).toMatchObject([{ id: '@ollama/qwen3:8b', where: 'here', contextMax: 262_144, efforts: ['off', 'low', 'high'], price: null, bytes: 5e9 }, { id: '@ollama/glm-5.4:cloud', where: 'cloud', contextMax: 1_000_000, price: { input: 1.4, output: 4.4 }, priceFrom: 'list', bytes: null }])

    // What runs here has to fit here, like every other model on this computer.
    const grid = await ask['tuning.locks']({ modelId: '@ollama/qwen3:8b' })
    expect(grid.measure).toBeUndefined()
    expect(grid.cells.filter((c) => c.contextTokens === 262_144).every((c) => c.state !== 'open')).toBe(true)

    const s = await code(service, '@ollama/qwen3:8b')
    const answer = await say(service, s, 'What is the code word?')
    expect(answer).toMatchObject({ state: 'done', text: 'It is saffron.' })
    expect(answer.stats).toMatchObject({ readTokens: 1_000, writtenTokens: 30 })
    expect(answer.stats).not.toHaveProperty('sentTo')
    expect(answer.stats).not.toHaveProperty('cost')
    expect(did).toEqual(['stop'])
    const [first, second] = p.chats('/api/chat')
    expect(first).toMatchObject({ model: 'qwen3:8b', think: 'high', keep_alive: '10m', options: { num_ctx: s.contextTokens } })
    expect(first!.tools.length).toBeGreaterThan(3)
    expect(second!.messages.slice(-2)).toMatchObject([{ role: 'assistant', thinking: 'I should look.', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'note.txt' } } }] }, { role: 'tool', tool_name: 'read_file', content: expect.stringContaining('saffron') }])
    // The window in use is what Ollama counted, not a guess.
    expect(await ask['sessions.context']({ id: s.id })).toMatchObject({ used: 1_010 })
  })
  it('on this computer, with a model that runs in the cloud: says where the words go and what it costs', async () => {
    const p = await provider(local({ '/api/chat': () => ({ lines: [{ message: { content: 'Hi.' }, done: false }, { done: true, done_reason: 'stop', prompt_eval_count: 1_000_000, prompt_eval_cached_count: 0, eval_count: 100_000 }] }) }))
    const { service, ask, did } = await open()
    await ask['connections.add']({ kind: 'ollama', address: p.origin })
    const s = await ask['sessions.create']({ kind: 'chat', modelId: '@ollama/glm-5.4:cloud' })
    const { stats } = await say(service, s, 'Hello')
    expect(stats).toMatchObject({ sentTo: ['Ollama Cloud'], cost: { from: 'estimate' } })
    expect(stats!.cost!.usd).toBeCloseTo(1.4 + 0.44)
    expect(did).toEqual([])
    expect(p.chats('/api/chat')[0]!.options).not.toHaveProperty('num_ctx')
    expect((await ask['spending.month'](undefined)).models).toMatchObject([{ label: 'glm-5.4:cloud', calls: 1, readTokens: 1_000_000 }])
  })
  it('in the cloud: refuses a wrong key, and shows what is left of the credits', async () => {
    let good = false
    const p = await provider({
      '/api/tags': () => ({ json: { models: [{ name: 'glm-5.4', size: 0, capabilities: ['completion', 'tools', 'thinking'] }, ...Array.from({ length: 9 }, (_, i) => ({ name: `m${i}`, size: 0, capabilities: ['completion'] }))] } }),
      '/api/balance': () => (good ? { json: { included: { balance_usd: 45, allowance_usd: 60, period: { from: '2026-12-01T00:00:00Z', until: '2027-01-01T00:00:00Z' } }, purchased: { balance_usd: 5 } } } : { status: 401, json: { error: 'invalid key' } }),
      '/api/usage': () => ({ json: { totals: { usage_usd: 15.5 } } }),
      '/api/show': () => show({ model_info: { '.context_length': 1_000_000 } }),
    })
    const { ask } = await open({ 'ollama-cloud': p.origin })
    await expect(Promise.resolve(ask['connections.add']({ kind: 'ollama-cloud' }))).rejects.toThrow('needs a key')
    await expect(Promise.resolve(ask['connections.add']({ kind: 'ollama-cloud', key: KEY }))).rejects.toThrow('doesn\'t accept this key')
    expect((await ask['connections.list'](undefined)).connections).toEqual([])
    good = true
    const { connections, models } = await ask['connections.add']({ kind: 'ollama-cloud', key: KEY })
    expect(connections[0]).toMatchObject({ where: 'cloud', hasKey: true, shown: 0, models: 10, balance: { left: { amount: 50 }, plan: { leftUsd: 45, ofUsd: 60 }, used: { usd: 15.5 } } })
    expect(models).toEqual([])
    expect(await ask['connections.choose']({ modelId: '@ollama-cloud/glm-5.4', shown: true })).toMatchObject({ contextMax: 1_000_000, efforts: ['off', 'low', 'high'], shown: true })
  })
  it('in the cloud on an older plan: shows the limits in percent', async () => {
    const p = await provider({ '/api/tags': () => ({ json: { models: [{ name: 'glm-5.4', size: 0 }] } }), '/api/balance': () => ({ json: { included: { session: { remaining_percent: 75, resets_at: '2026-12-25T20:00:00Z' }, weekly: { remaining_percent: 40, resets_at: '2026-12-28T00:00:00Z' } }, purchased: null } }) })
    const { ask } = await open({ 'ollama-cloud': p.origin })
    expect((await ask['connections.add']({ kind: 'ollama-cloud', key: KEY })).connections[0]!.balance).toMatchObject({ left: null, plan: null, limits: [{ name: 'These few hours', leftPercent: 75 }, { name: 'This week', leftPercent: 40 }] })
  })
  it('gives the memory back before the app\'s own engine starts', async () => {
    const p = await provider(local({ '/api/chat': () => ({ lines: [{ message: { content: 'Hi.' }, done: false }, { done: true, prompt_eval_count: 10, eval_count: 2 }] }) }))
    const { service, ask } = await open()
    await ask['connections.add']({ kind: 'ollama', address: p.origin })
    await say(service, await ask['sessions.create']({ kind: 'chat', modelId: '@ollama/qwen3:8b' }), 'Hello')
    await service.connector.release()
    expect(p.chats('/api/generate')).toEqual([{ model: 'qwen3:8b', keep_alive: 0 }])
  })
})

describe('OpenRouter and others that speak the same language', () => {
  const MODEL = { id: 'maker/smart', name: 'Maker: Smart', context_length: 400_000, architecture: { output_modalities: ['text'] }, pricing: { prompt: '0.000002', completion: '0.00001', input_cache_read: '0.0000002' }, top_provider: { max_completion_tokens: 64_000 }, supported_parameters: ['tools', 'reasoning'], reasoning: { mandatory: false, supported_efforts: ['low', 'medium', 'high', 'xhigh'] } }
  const routes = (chat: Route): Record<string, Route> => ({ '/models': () => ({ json: { data: [MODEL, { id: 'maker/paint', architecture: { output_modalities: ['image'] } }] } }), '/key': () => ({ json: { data: { limit: 20, limit_remaining: 12.5, usage_monthly: 7.5 } } }), '/credits': () => ({ status: 403, json: { error: { message: 'Only management keys' } } }), '/chat/completions': chat })

  it('stops a thought that never ends, asks once more, says so, and counts the money of both', async () => {
    const p = await provider(routes((_, n) => (n === 1 ? { sse: [{ choices: [{ delta: { reasoning: 'Hmm, or maybe not. '.repeat(40) } }] }], hang: true } : { sse: [{ choices: [{ delta: { content: 'Four.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 2, cost: 0.01 } }] }))), { service, ask } = await open({ openrouter: p.origin })
    await ask['connections.add']({ kind: 'openrouter', key: KEY }); service.preferences.set({ thinkSeconds: 0.2 })
    const s = await code(service, `@openrouter/${MODEL.id}`), m = await say(service, s, 'What is two and two?')
    expect(m).toMatchObject({ state: 'done', text: 'Four.', stats: { hurried: true } }); expect(m.stats!.cost!.usd).toBeGreaterThan(0.01); expect(p.chats('/chat/completions')).toHaveLength(2)
  })
  it('uses the exact cost the provider reports, and hands its thinking back', async () => {
    const p = await provider(routes((_, n) => ({ sse: n === 1
      ? [': OPENROUTER PROCESSING', { choices: [{ delta: { reasoning: 'Look first.', reasoning_details: [{ type: 'reasoning.encrypted', data: 'sealed' }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, id: 'x1', function: { name: 'read_file', arguments: '{"path":' } }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"note.txt"}' } }] } }] }, { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }, { choices: [], usage: { prompt_tokens: 1_000, completion_tokens: 30, cost: 0.0023 } }, 'data: [DONE]']
      : [{ choices: [{ delta: { content: 'It is saffron.' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 1_100, completion_tokens: 8, prompt_tokens_details: { cached_tokens: 1_000 }, cost: 0.0005 } }, 'data: [DONE]'] })))
    const { service, ask } = await open({ openrouter: p.origin })
    const { connections, models } = await ask['connections.add']({ kind: 'openrouter', key: KEY })
    expect(connections[0]!.balance).toMatchObject({ left: { amount: 12.5, currency: 'USD' }, used: { usd: 7.5 } })
    expect(models).toMatchObject([{ id: '@openrouter/maker/smart', efforts: ['off', 'low', 'high', 'max'], price: { input: 2, cached: 0.2, output: 10 }, priceFrom: 'provider' }])
    const answer = await say(service, await code(service, '@openrouter/maker/smart', 'max'), 'What is the code word?')
    expect(answer).toMatchObject({ state: 'done', text: 'It is saffron.', stats: { sentTo: ['OpenRouter'], cost: { from: 'provider' } } })
    expect(answer.stats!.cost!.usd).toBeCloseTo(0.0028)
    const [first, second] = p.chats('/chat/completions')
    expect(first).toMatchObject({ model: 'maker/smart', reasoning: { effort: 'xhigh' }, max_tokens: 64_000, stream: true })
    const [asked, result] = second!.messages.slice(-2)
    expect(asked).toMatchObject({ role: 'assistant', reasoning_details: [{ type: 'reasoning.encrypted', data: 'sealed' }], tool_calls: [{ function: { name: 'read_file', arguments: READ } }] })
    expect(result).toMatchObject({ role: 'tool', tool_call_id: asked.tool_calls[0].id })
    expect(p.asked.every((a) => a.path === '/models' || a.headers.authorization === `Bearer ${KEY}`)).toBe(true)
  })
  it('leaves the model of this computer alone after a run with a cloud model that rests', async () => {
    const p = await provider(routes(() => ({ sse: [{ choices: [{ delta: { content: 'Hi.' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } }] })))
    const { service, ask, did } = await open({ openrouter: p.origin })
    await ask['connections.add']({ kind: 'openrouter', key: KEY })
    const s = await ask['schedules.add']({ title: 'T', task: 'Say hi.', when: { kind: 'days', every: 1, start: '2027-01-01', times: ['08:00'] }, kind: 'chat', folder: null, modelId: '@openrouter/maker/smart', effort: 'low', permission: 'read-only', web: false, into: 'new', missed: 'run', rest: true })
    await ask['schedules.run']({ id: s.id }); await until(() => service.schedules.list()[0]!.runs[0]!.state === 'done'); await new Promise((ok) => setTimeout(ok, 300))
    expect(did).not.toContain('stop')
  })
  it('stops at the monthly budget before anything is sent, and lets free models through', async () => {
    const p = await provider(routes(() => ({ sse: [{ choices: [{ delta: { content: 'Hi.' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.6 } }] })))
    const { service, ask } = await open({ openrouter: p.origin })
    await ask['connections.add']({ kind: 'openrouter', key: KEY })
    await ask['settings.set']({ monthlyBudgetUsd: 0.5 })
    const s = await ask['sessions.create']({ kind: 'chat', modelId: '@openrouter/maker/smart' })
    expect(await say(service, s, 'Hello')).toMatchObject({ state: 'done' })
    expect(await say(service, s, 'Again')).toMatchObject({ state: 'failed', error: expect.stringContaining('Your budget of $0.5') })
    expect(p.chats('/chat/completions')).toHaveLength(1)
    await ask['connections.choose']({ modelId: '@openrouter/maker/smart', price: { input: 0, cached: 0, output: 0 } })
    expect(await say(service, s, 'Free now')).toMatchObject({ state: 'done' })
  })
  it('waits when the provider is busy, and explains a refusal without showing the key', async () => {
    const p = await provider(routes((_, n) => (n === 1 ? { status: 429, headers: { 'retry-after': '0.05' }, json: { error: { message: 'slow down' } } } : n === 2 ? { sse: [{ choices: [{ delta: { content: 'Hi.' }, finish_reason: 'stop' }] }] } : { status: 402, json: { error: { message: `No credits for ${KEY}` } } })))
    const { service, ask } = await open({ openrouter: p.origin })
    await ask['connections.add']({ kind: 'openrouter', key: KEY })
    const s = await ask['sessions.create']({ kind: 'chat', modelId: '@openrouter/maker/smart' })
    expect(await say(service, s, 'Hello')).toMatchObject({ state: 'done', text: 'Hi.' })
    expect((await say(service, s, 'Again')).error).toBe('Your credits at OpenRouter are used up, or this model needs a paid plan. It says: No credits for your key')
  })
  it('says so when an answer breaks off, keeps the words, and counts them', async () => {
    const p = await provider(routes(() => ({ sse: [{ choices: [{ delta: { content: 'Half an answer that is long enough to be worth something' } }] }], cut: true })))
    const { service, ask } = await open({ openrouter: p.origin })
    await ask['connections.add']({ kind: 'openrouter', key: KEY })
    const m = await say(service, await ask['sessions.create']({ kind: 'chat', modelId: '@openrouter/maker/smart' }), 'Hello')
    expect(m).toMatchObject({ state: 'failed', text: expect.stringContaining('Half an answer') })
    expect(m.error).toMatch(/OpenRouter/)
    expect((await ask['spending.month'](undefined)).total).toMatchObject({ calls: 1, reportedUsd: 0 })
  })
  it('can be stopped while it writes', async () => {
    const p = await provider(routes(() => ({ sse: [{ choices: [{ delta: { content: 'One two three four' } }] }], hang: true })))
    const { service, ask } = await open({ openrouter: p.origin })
    await ask['connections.add']({ kind: 'openrouter', key: KEY })
    const s = await ask['sessions.create']({ kind: 'chat', modelId: '@openrouter/maker/smart' })
    let seen = ''
    service.onPush((topic, d) => { if (topic === 'answer.delta') seen += (d as { text?: string }).text ?? '' })
    await ask['chat.send']({ sessionId: s.id, text: 'Count' })
    await until(() => seen.includes('four'))
    await ask['chat.stop']({ sessionId: s.id })
    await until(() => service.sessions.get(s.id).state === 'idle')
    expect(service.sessions.messages(s.id).at(-1)).toMatchObject({ state: 'stopped', text: 'One two three four' })
  })
  it('DeepSeek: shows the balance in its own currency and always returns the thinking', async () => {
    const p = await provider({ '/models': () => ({ json: { data: [{ id: 'deepseek-v4-pro' }] } }), '/user/balance': () => ({ json: { is_available: true, balance_infos: [{ currency: 'CNY', total_balance: '110.00' }] } }),
      '/chat/completions': (_, n) => ({ sse: n === 1 ? [{ choices: [{ delta: { reasoning_content: 'Look.' } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'read_file', arguments: READ } }] }, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 100, prompt_cache_hit_tokens: 40, completion_tokens: 10 } }] : [{ choices: [{ delta: { content: 'saffron' }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 1 } }] }) })
    const { service, ask } = await open({ deepseek: p.origin })
    expect((await ask['connections.add']({ kind: 'deepseek', key: KEY })).connections[0]!.balance!.left).toEqual({ amount: 110, currency: 'CNY' })
    const s = await code(service, '@deepseek/deepseek-v4-pro')
    await say(service, s, 'What is the code word?')
    await say(service, s, 'Thanks')
    const bodies = p.chats('/chat/completions')
    expect(bodies[0]).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'high', stream_options: { include_usage: true } })
    // Earlier thinking has to come back in every later request, also when the message it belongs to is over.
    expect(bodies[2]!.messages.filter((m: { role: string }) => m.role === 'assistant')).toMatchObject([{ reasoning_content: 'Look.' }, { reasoning_content: '' }])
  })
  it('a server of the user: finds the right path, needs no key and costs nothing', async () => {
    const p = await provider({ '/v1/models': () => ({ json: { data: [{ id: 'home-model', max_model_len: 65_536 }] } }), '/v1/chat/completions': () => ({ sse: [{ choices: [{ delta: { content: 'Hi.' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } }] }) })
    const { service, ask, did } = await open()
    const { connections, models } = await ask['connections.add']({ kind: 'custom', name: 'My server', address: p.origin.replace('http://', '') })
    expect(connections[0]).toMatchObject({ name: 'My server', where: 'here', address: `${p.origin}/v1` })
    expect(models).toMatchObject([{ id: '@custom/home-model', contextMax: 65_536, price: null }])
    const m = await say(service, await ask['sessions.create']({ kind: 'chat', modelId: '@custom/home-model' }), 'Hello')
    expect(m.stats).not.toHaveProperty('cost')
    expect(p.chats('/v1/chat/completions')[0]).not.toHaveProperty('reasoning_effort')
    expect(did).toEqual(['stop'])
  })
  it.each([true, false])('a server of the user is told not to think for short tasks, and still works when it does not know that wish: %s', async (knows) => {
    const p = await provider({ '/v1/models': () => ({ json: { data: [{ id: 'home-model', max_model_len: 65_536 }] } }), '/v1/chat/completions': (b: { reasoning_effort?: string }) => (b.reasoning_effort && !knows ? { status: 400, json: { error: { message: 'unknown field reasoning_effort' } } } : { sse: [{ choices: [{ delta: { content: 'Short.' }, finish_reason: 'stop' }] }] }) })
    const { service, ask } = await open(); await ask['connections.add']({ kind: 'custom', address: `${p.origin}/v1` })
    const s = await ask['sessions.create']({ kind: 'chat', modelId: '@custom/home-model' }); for (const t of ['heron ', 'crane ', 'stork ']) await say(service, s, t.repeat(900))
    await ask['sessions.shorten']({ id: s.id }); const all = p.chats('/v1/chat/completions'), notes = all.filter((b) => JSON.stringify(b).includes('Below is a chat'))
    expect(notes.map((b) => b.reasoning_effort)).toEqual(knows ? ['none'] : ['none', undefined]); expect(all.filter((b) => !notes.includes(b)).some((b) => b.reasoning_effort)).toBe(false)
    // It may think before the first word, so there is room for that too.
    expect(notes[0]!.max_tokens).toBeGreaterThan(8_000)
  })
})

describe('OpenAI', () => {
  it('uses its own endpoint, stores nothing there, and returns the sealed thinking', async () => {
    const thought = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'sealed' }
    const p = await provider({ '/models': () => ({ json: { data: [{ id: 'gpt-6.2-sol', created: 2 }, { id: 'gpt-image-3', created: 3 }, { id: 'text-embedding-4', created: 1 }] } }),
      '/responses': (_, n) => ({ sse: n === 1
        ? [{ type: 'response.created' }, { type: 'response.reasoning_summary_text.delta', delta: 'Look first.' }, { type: 'response.output_item.done', item: thought }, { type: 'response.output_item.done', item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'read_file', arguments: READ } }, { type: 'response.completed', response: { usage: { input_tokens: 1_000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 100 } } }]
        : [{ type: 'response.output_text.delta', delta: 'It is saffron.' }, { type: 'response.output_item.done', item: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'It is saffron.' }] } }, { type: 'response.completed', response: { usage: { input_tokens: 2_000, input_tokens_details: { cached_tokens: 1_000 }, output_tokens: 10 } } }] }) })
    const { service, ask } = await open({ openai: p.origin })
    const { models } = await ask['connections.add']({ kind: 'openai', key: KEY })
    expect(models).toMatchObject([{ name: 'gpt-6.2-sol', contextMax: 1_050_000, efforts: ['low', 'high', 'max'], price: { input: 2, output: 10 }, priceFrom: 'list' }])
    const answer = await say(service, await code(service, '@openai/gpt-6.2-sol'), 'What is the code word?')
    expect(answer).toMatchObject({ state: 'done', text: 'It is saffron.' })
    expect(answer.stats!.cost).toEqual({ from: 'estimate', usd: expect.closeTo((1_000 * 2 + 100 * 10 + 1_000 * 2 + 1_000 * 0.1 + 10 * 10) / 1e6) })
    const [first, second] = p.chats('/responses')
    expect(first).toMatchObject({ store: false, reasoning: { effort: 'high', summary: 'auto' }, instructions: expect.any(String), tools: expect.arrayContaining([expect.objectContaining({ type: 'function', name: 'read_file', strict: false })]) })
    const [sealed, call, output] = second!.input.slice(-3)
    expect(sealed).toEqual(thought)
    expect(call).toMatchObject({ type: 'function_call', name: 'read_file' })
    expect(output).toMatchObject({ type: 'function_call_output', call_id: call.call_id, output: expect.stringContaining('saffron') })
  })
})

describe('Anthropic', () => {
  const CAN = { image_input: { supported: true }, thinking: { supported: true, types: { adaptive: { supported: true }, enabled: { supported: false } } }, effort: { supported: true, low: { supported: true }, medium: { supported: true }, high: { supported: true }, xhigh: { supported: true }, max: { supported: true } } }
  const models: Route = () => ({ json: { data: [{ id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6', max_input_tokens: 1_000_000, max_tokens: 128_000, capabilities: CAN }], has_more: false, last_id: 'claude-opus-5-6' } })
  const start = { type: 'message_start', message: { usage: { input_tokens: 100, cache_creation_input_tokens: 900, cache_read_input_tokens: 0, output_tokens: 1 } } }
  const first = [start,
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Look first.' } }, { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'signed' } }, { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: {} } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"path":' } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"note.txt"}' } }, { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 50 } }, { type: 'message_stop' }]
  const last = [start, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'It is saffron.' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 10 } }, { type: 'message_stop' }]

  it('hands signed thinking back untouched, and offers no effort the model refuses', async () => {
    const p = await provider({ '/v1/models': models, '/v1/messages': (_, n) => ({ sse: n === 1 ? first : last }) })
    const { service, ask } = await open({ anthropic: p.origin })
    expect((await ask['connections.add']({ kind: 'anthropic', key: KEY })).models).toMatchObject([{ label: 'Claude Opus 5.6', contextMax: 1_000_000, efforts: ['low', 'high', 'max'], price: { input: 4, output: 20 } }])
    const answer = await say(service, await code(service, '@anthropic/claude-opus-5-6'), 'What is the code word?')
    expect(answer).toMatchObject({ state: 'done', text: 'It is saffron.', stats: { sentTo: ['Anthropic'] } })
    expect(answer.stats!.cost!.usd).toBeCloseTo((2 * (100 * 4 + 900 * 5) + 60 * 20) / 1e6)
    const [a, b] = p.chats('/v1/messages')
    expect(a).toMatchObject({ thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort: 'high' }, system: [{ type: 'text', cache_control: { type: 'ephemeral' } }] })
    for (const no of ['temperature', 'top_p', 'top_k', 'tool_choice']) expect(a).not.toHaveProperty(no)
    const [said, results] = b!.messages.slice(-2)
    expect(said).toMatchObject({ role: 'assistant', content: [{ type: 'thinking', thinking: 'Look first.', signature: 'signed' }, { type: 'tool_use', name: 'read_file', input: { path: 'note.txt' } }] })
    expect(results).toMatchObject({ role: 'user', content: [{ type: 'tool_result', tool_use_id: said.content[1].id }] })
    expect(p.asked[0]!.headers).toMatchObject({ 'x-api-key': KEY, 'anthropic-version': '2026-10-21' })
  })
  it('tells a refusal from an answer, and never runs a tool of a broken stream', async () => {
    const p = await provider({ '/v1/models': models, '/v1/messages': (_, n) => ({ sse: n === 1 ? [start, { type: 'message_delta', delta: { stop_reason: 'refusal' }, usage: {} }, { type: 'message_stop' }] : first.slice(0, -2) }) })
    const { service, ask } = await open({ anthropic: p.origin })
    await ask['connections.add']({ kind: 'anthropic', key: KEY })
    const s = await code(service, '@anthropic/claude-opus-5-6')
    expect((await say(service, s, 'One')).error).toContain('Claude declined')
    expect(await say(service, s, 'Two')).toMatchObject({ state: 'failed', error: expect.stringContaining('stopped in the middle') })
  })
})

describe('every connection', () => {
  it('keeps the key encrypted, never shows it, and works again after a restart', async () => {
    const p = await provider({ '/models': () => ({ json: { data: [{ id: 'mistral-large-4-0', max_context_length: 256_000, capabilities: { completion_chat: true, function_calling: true } }] } }), '/chat/completions': () => ({ sse: [{ choices: [{ delta: { content: [{ type: 'thinking', thinking: [{ type: 'text', text: 'Hm.' }] }] } }] }, { choices: [{ delta: { content: 'Hi.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2 } }] }) })
    const one = await open({ mistral: p.origin })
    const list = await one.ask['connections.add']({ kind: 'mistral', key: KEY })
    expect(JSON.stringify(list)).not.toContain(KEY)
    await one.close()
    for (const f of ['app.db', 'app.db-wal']) { try { expect(readFileSync(join(folder, 'data', f)).includes(KEY)).toBe(false) } catch (e) { if ((e as { code?: string }).code !== 'ENOENT') throw e } }
    const two = await open()
    const s = await two.ask['sessions.create']({ kind: 'chat', modelId: '@mistral/mistral-large-4-0' })
    expect(await say(two.service, s, 'Hello')).toMatchObject({ state: 'done', text: 'Hi.', thinking: 'Hm.' })
    expect(p.asked.at(-1)!.headers.authorization).toBe(`Bearer ${KEY}`)
  })
  it('does not carry a key over to another server', async () => {
    const routes = { '/v1/models': () => ({ json: { data: [{ id: 'a' }] } }) }
    const p = await provider(routes), other = await provider(routes)
    const { ask } = await open()
    await ask['connections.add']({ kind: 'custom', address: `${p.origin}/v1`, key: KEY })
    await expect(Promise.resolve(ask['connections.update']({ id: 'custom', address: `${other.origin}/v1` }))).rejects.toThrow('Enter the key again')
    expect(other.asked).toEqual([])
  })
  it('gives easy questions to the small model, and hard ones to the main model', async () => {
    const done = (delta: object, tokens = 100) => ({ sse: [{ choices: [{ delta, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: tokens, completion_tokens: 5 } }] })
    const wants = (difficulty: string) => done({ tool_calls: [{ index: 0, id: 'h', function: { name: 'ask_helper', arguments: JSON.stringify({ task: 'Where is the code word?', difficulty }) } }] })
    const isHelper = (b: { messages: { content: string }[] }): boolean => b.messages[0]!.content.startsWith('You are a helper')
    const main = await provider({ '/models': () => ({ json: { data: [{ id: 'deepseek-v4-pro' }] } }), '/user/balance': () => ({ json: {} }), '/chat/completions': (b) => (isHelper(b as never) ? done({ content: 'main helper' }) : b.messages.length > 5 ? done({ content: 'Both are back.' }) : wants(b.messages.length > 3 ? 'hard' : 'easy')) })
    const small = await provider({ '/v1/models': () => ({ json: { data: [{ id: 'little', max_model_len: 32_768 }] } }), '/v1/chat/completions': () => done({ content: 'In note.txt, line 1.' }) })
    const { service, ask } = await open({ deepseek: main.origin })
    await ask['connections.add']({ kind: 'deepseek', key: KEY })
    await ask['connections.add']({ kind: 'custom', address: `${small.origin}/v1` })
    await ask['settings.set']({ smallModelId: '@custom/little' })
    const m = await say(service, await code(service, '@deepseek/deepseek-v4-pro'), 'Find it')
    expect(m).toMatchObject({ state: 'done', text: 'Both are back.', stats: { sentTo: ['DeepSeek'] } })
    expect(m.steps!.map((s) => s.calls[0]!.output)).toEqual([expect.stringContaining('In note.txt'), expect.stringContaining('main helper')])
    expect(small.chats('/v1/chat/completions')).toHaveLength(1)
    // The hard one was paid, so it is part of what this answer cost.
    expect((await ask['spending.month'](undefined)).total.calls).toBe(4)
    expect(m.stats!.cost!.usd).toBeCloseTo((4 * (100 * 1.32 + 5 * 3.96)) / 1e6)
  })
  it('works on one prompt at a time, also when nothing runs here', async () => {
    let now = 0
    const p = await provider({ '/models': () => ({ json: { data: [{ id: 'deepseek-flash' }] } }), '/user/balance': () => ({ json: {} }), '/chat/completions': () => { now++; return { sse: [{ choices: [{ delta: { content: 'Hi' } }] }], hang: true } } })
    const { service, ask } = await open({ deepseek: p.origin })
    await ask['connections.add']({ kind: 'deepseek', key: KEY })
    const [a, b] = [(await ask['sessions.create']({ kind: 'chat' })).id, (await ask['sessions.create']({ kind: 'chat' })).id], waits = (id: string): boolean => !!service.sessions.get(id).waits
    for (const sessionId of [a, b]) await ask['chat.send']({ sessionId, text: 'Hello' })
    await until(() => now === 1 && waits(b)); await new Promise((r) => setTimeout(r, 200)); expect(now).toBe(1); expect(waits(a)).toBe(false)
    service.chat.stop(a); await until(() => now === 2); expect(waits(b)).toBe(false)
    service.chat.stopAll()
  })
  it('rewrites a dictated text with the model of the session, and never hands back half of it', async () => {
    const p = await provider({ '/v1/models': () => ({ json: { data: [{ id: 'a' }] } }), '/v1/chat/completions': (_, n) => ({ sse: [{ choices: [{ delta: { content: 'Call me tomorrow.' }, finish_reason: n === 1 ? 'stop' : 'length' }] }] }) })
    const { service, ask } = await open()
    await ask['connections.add']({ kind: 'custom', address: `${p.origin}/v1` })
    const s = await ask['sessions.create']({ kind: 'chat' })
    const input = { sessionId: s.id, way: 'clean' as const, text: 'um call me call me tomorrow' }
    expect(await ask['voice.rewrite']({ id: '1', ...input })).toEqual({ text: 'Call me tomorrow.' })
    expect(service.sessions.messages(s.id)).toEqual([])
    await expect(Promise.resolve(ask['voice.rewrite']({ id: '2', ...input }))).rejects.toThrow('too long')
  })
  it('leaves nothing pointing to a model that is gone', async () => {
    const p = await provider({ '/v1/models': () => ({ json: { data: [{ id: 'a' }] } }) })
    const { service, ask } = await open()
    await ask['connections.add']({ kind: 'custom', address: `${p.origin}/v1` })
    await ask['settings.set']({ mainModelId: '@custom/a', roles: { chat: '@custom/a', work: null } })
    const s = await ask['sessions.create']({ kind: 'chat' })
    expect(s.modelId).toBe('@custom/a')
    await ask['connections.remove']({ id: 'custom' })
    expect(await ask['settings.get'](undefined)).toMatchObject({ mainModelId: null, roles: { chat: null } })
    await expect(Promise.resolve(service.handlers['chat.send']({ sessionId: s.id, text: 'Hello' }))).rejects.toThrow('no longer connected')
  })
  it('shows what an answer can cost, and only locks a window the thinking alone would fill', async () => {
    const p = await provider({ '/models': () => ({ json: { data: [{ id: 'gpt-6.2-sol' }] } }) })
    const { ask } = await open({ openai: p.origin })
    await ask['connections.add']({ kind: 'openai', key: KEY })
    const g = await ask['tuning.locks']({ modelId: '@openai/gpt-6.2-sol' })
    expect(g).toMatchObject({ measure: 'cost', efforts: ['low', 'high', 'max'] })
    expect(g.contexts.at(-1)).toBe(1_050_000)
    expect(g.cells.find((c) => c.effort === 'max' && c.contextTokens === 32_768)).toMatchObject({ state: 'no-room' })
    // Above 272,000 tokens OpenAI charges double for all of it.
    expect(g.cells.find((c) => c.effort === 'low' && c.contextTokens === 524_288)!.usd).toBeCloseTo(((524_288 - 3_000) * 4 + 3_000 * 15) / 1e6)
  })
})
