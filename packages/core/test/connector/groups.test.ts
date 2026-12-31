import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { ConnectionKind, EngineStatus, Push, Session } from '@app/shared'
import type { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import { openShelf } from '../../src/store/index.ts'
import { until } from '../store/local-server.ts'
import { LAPTOP } from '../tuning/samples.ts'
import { fakeProvider, type Route, type Said } from './fake-provider.ts'

let folder: string, project: string, closing: (() => Promise<void>)[]
/** Stand-ins are on this computer. These kinds count as the cloud all the same. */
const KINDS = ['mistral', 'deepseek'] as const
let cloud: Partial<Record<ConnectionKind, string>>
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'groups-')); project = join(folder, 'project'); mkdirSync(project); writeFileSync(join(project, 'note.txt'), 'The code word is saffron.\n'); closing = []; cloud = {} })
afterEach(async () => { for (const c of closing.reverse()) await c(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

async function open(silence?: number) {
  const shelf = await openShelf(join(folder, 'store'), { catalog: () => [], engineBuilds: () => [] }), did: string[] = []
  const status: EngineStatus = { state: 'ready', modelId: 'own', contextTokens: 8_192, backend: null, fit: null }
  const engine = { status, onChange: () => {}, pid: null, ram: () => 0, serves: () => true, stop: async () => { did.push('stop'); status.state = 'stopped' }, count: async () => 10 } as unknown as Engine
  const service = new Service({ folder: join(folder, 'data'), version: '0', shelf, engine, readHardware: async () => LAPTOP, addresses: cloud, silence })
  let closed = false
  const close = async (): Promise<void> => { if (!closed) { closed = true; await shelf.close(); await service.close() } }
  closing.push(close)
  return { service, ask: service.handlers, close, did }
}
type Answer = (n: number, body: any) => Said
const words = (text: string, headers?: Record<string, string>): Said => ({ ...(headers ? { headers } : {}), sse: [{ choices: [{ delta: { content: text } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 5 } }, 'data: [DONE]'] })
const calls = (tool: string, input: object, extra?: object): Said => ({ sse: [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: tool, arguments: JSON.stringify(input) }, ...extra }] } }] }, { choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 100, completion_tokens: 5 } }, 'data: [DONE]'] })
const limit = (seconds: number): Said => ({ status: 429, headers: { 'retry-after': String(seconds) }, json: { error: { message: 'Rate limit reached.' } } })
/** One provider, and what each key gets there. */
async function company(models: Record<string, { window?: number; key?: string; answer: Answer }>, at = '/v1') {
  const count = new Map<string, number>()
  const routes: Record<string, Route> = {
    [`${at}/models`]: () => ({ json: { data: Object.entries(models).map(([id, m]) => ({ id, context_length: m.window ?? 131_072 })) } }),
    [`${at}/chat/completions`]: (body) => { const n = (count.get(body.model) ?? 0) + 1; count.set(body.model, n); return models[body.model]!.answer(n, body) },
  }
  const p = await fakeProvider(routes)
  closing.push(p.close)
  return { ...p, address: p.origin + at, said: () => p.chats(`${at}/chat/completions`) }
}
type Ask = Service['handlers']
/** Three places with one model each, and a group of them. */
async function group(ask: Ask, places: { address: string }[], more: { way?: 'turns' | 'order'; waits?: boolean; out?: boolean } = {}) {
  for (const [i, p] of places.entries()) {
    const kind = more.out ? KINDS[places.indexOf(p)]! : 'custom'
    if (more.out) cloud[kind] = p.address
    await ask['connections.add']({ kind, name: `Place ${i + 1}`, ...(more.out ? {} : { address: p.address }), key: `key-number-${i + 1}` })
  }
  const { models } = await ask['connections.list']()
  const { groups } = await ask['groups.save']({ name: 'Free', way: more.way ?? 'order', waits: more.waits ?? false, members: models.map((m) => m.id) })
  return groups[0]!
}
async function say(service: Service, s: Session, text: string) {
  await service.handlers['chat.send']({ sessionId: s.id, text })
  await until(() => service.sessions.get(s.id).state === 'idle')
  return service.sessions.messages(s.id).at(-1)!
}
const chat = (ask: Ask, modelId: string): Promise<Session> => Promise.resolve(ask['sessions.create']({ kind: 'chat', modelId }))
const code = async (ask: Ask, modelId: string): Promise<Session> => { const s = await ask['sessions.create']({ kind: 'work', folder: project, modelId }); return ask['sessions.update']({ id: s.id, permission: 'free-in-folder' }) }
const states = async (ask: Ask): Promise<string[]> => (await ask['connections.list']()).groups[0]!.members.map((m) => m.state)

it('takes several keys of the same provider, and goes round', async () => {
  const { service, ask } = await open(), p = await company({ m: { answer: () => words('Hi') } })
  const g = await group(ask, [p, p, p], { way: 'turns', out: true })
  expect(g.members.map((m) => [m.connection, m.state])).toEqual([['Place 1', 'ready'], ['Place 2', 'ready'], ['Place 3', 'ready']])
  await expect(Promise.resolve(ask['connections.add']({ kind: 'mistral', key: 'key-number-2' }))).rejects.toThrow('already there')
  const s = await chat(ask, g.modelId)
  for (const t of ['one', 'two', 'three', 'four']) await say(service, s, t)
  expect(p.asked.filter((a) => a.path.endsWith('completions')).map((a) => a.headers.authorization!.slice(-1))).toEqual(['1', '2', '3', '1'])
  const last = service.sessions.messages(s.id).at(-1)!
  expect(last.stats).toMatchObject({ by: ['m at Place 1'], sentTo: ['Place 1'] })
  expect((await ask['connections.list']()).groups[0]!.members.map((m) => m.today)).toEqual([2, 1, 1])
})
it('goes on in the middle of the work when one is at its limit, and leaves that one alone until it is back', async () => {
  const { service, ask } = await open()
  const a = await company({ first: { answer: (n) => (n === 1 ? calls('read_file', { path: 'note.txt' }) : limit(3_600)) } }), b = await company({ second: { answer: () => words('It is saffron.') } })
  const g = await group(ask, [a, b], { out: true }), s = await code(ask, g.modelId), m = await say(service, s, 'What is the code word?')
  expect(m).toMatchObject({ state: 'done', text: 'It is saffron.', stats: { by: ['first at Place 1', 'second at Place 2'], sentTo: ['Place 1', 'Place 2'] } })
  expect(m.steps).toHaveLength(1)
  // The second one gets the whole work so far, with what the tool gave back.
  expect(JSON.stringify(b.said()[0]!.messages)).toContain('The code word is saffron')
  const [one] = (await ask['connections.list']()).groups[0]!.members
  expect(one).toMatchObject({ state: 'resting', why: 'Its limit is used up.' })
  expect(Date.parse(one!.until!) - Date.now()).toBeGreaterThan(3_500_000)
  await say(service, s, 'And again?')
  await say(service, s, 'And once more?')
  expect([a.said().length, b.said().length]).toEqual([2, 3])
})
it('stays with one model for all steps of a message', async () => {
  const { service, ask } = await open(), steps: Answer = (n) => (n % 3 ? calls('read_file', { path: 'note.txt', from: n }) : words('Done'))
  const a = await company({ a: { answer: steps } }), b = await company({ b: { answer: steps } }), g = await group(ask, [a, b], { way: 'turns' }), s = await code(ask, g.modelId)
  await say(service, s, 'Read it twice')
  expect([a.said().length, b.said().length]).toEqual([3, 0])
  await say(service, s, 'And again')
  expect([a.said().length, b.said().length]).toEqual([3, 3])
})
it('starts the step again elsewhere when an answer breaks off, and what was there to read stays until the new one is whole', async () => {
  const { service, ask } = await open(), heard: Push['answer.delta'][] = []
  service.onPush((topic, d) => { if (topic === 'answer.delta') heard.push(d as Push['answer.delta']) })
  const a = await company({ a: { answer: () => ({ sse: [{ choices: [{ delta: { content: 'The answer is wro' } }] }], cut: true }) } }), b = await company({ b: { answer: () => words('Right.') } })
  const g = await group(ask, [a, b], { out: true }), m = await say(service, await chat(ask, g.modelId), 'Go')
  expect(m).toMatchObject({ state: 'done', text: 'Right.', stats: { sentTo: ['Place 1', 'Place 2'] } })
  expect(heard.map((d) => d.held ?? (d.again ? 'again' : d.text))).toEqual(['The answer is wro', 'anew'])
  expect(await states(ask)).toEqual(['resting', 'ready'])
})
it('passes over a wrong key, no credits, a model that is gone, an error and an empty answer', async () => {
  const { service, ask } = await open(), no = (status: number): Answer => () => ({ status, json: { error: { message: 'No.' } } })
  const p = await Promise.all([no(401), no(402), no(404), no(500), no(400), (): Said => words(''), (): Said => words('Here.')].map((answer) => company({ m: { answer } })))
  const g = await group(ask, p), s = await chat(ask, g.modelId), m = await say(service, s, 'Go')
  expect(m).toMatchObject({ state: 'done', text: 'Here.', stats: { by: ['m at Place 7'] } })
  expect(await states(ask)).toEqual(['stuck', 'resting', 'resting', 'resting', 'ready', 'ready', 'ready'])
  await say(service, s, 'Again')
  expect(p.map((x) => x.said().length)).toEqual([1, 1, 1, 1, 2, 2, 2])
  await ask['groups.wake']({ id: g.id, modelId: g.members[0]!.modelId })
  expect((await states(ask))[0]).toBe('ready')
  expect(p[0]!.said()).toHaveLength(1)
})
it('asks another one when a company takes the question and never answers', async () => {
  const { service, ask } = await open(300), a = await company({ a: { answer: () => ({ sse: [], hang: true }) } }), b = await company({ b: { answer: () => words('Here.') } })
  const m = await say(service, await chat(ask, (await group(ask, [a, b], { out: true })).modelId), 'Go')
  expect(m).toMatchObject({ state: 'done', text: 'Here.', stats: { by: ['b at Place 2'], sentTo: ['Place 1', 'Place 2'] } })
  expect(await states(ask)).toEqual(['resting', 'ready'])
})
it('counts as outside as soon as one of its models is, also when another one is here', async () => {
  const { service, ask } = await open(), a = await company({ a: { answer: () => words('Hi') } }), b = await company({ b: { answer: () => words('Hi') } }), c = await company({ c: { answer: () => words('Hi') } })
  cloud.mistral = a.address; cloud.deepseek = c.address
  await ask['connections.add']({ kind: 'mistral', key: 'k' }); await ask['connections.add']({ kind: 'custom', name: 'Here', address: b.address }); await ask['connections.add']({ kind: 'deepseek', key: 'k' })
  const { groups: [g], models } = await ask['groups.save']({ name: 'Both', way: 'order', waits: false, members: ['@mistral/a', '@custom/b'] })
  expect(models[0]).toMatchObject({ where: 'cloud' })
  expect(service.connector.here(g!.modelId)).toBe(true)
  const s = await chat(ask, '@deepseek/c')
  await expect(Promise.resolve(ask['sessions.update']({ id: s.id, pair: { light: g!.modelId, leaves: 'words', limitUsd: null } }))).rejects.toThrow('has to run here')
  await ask['sessions.update']({ id: s.id, modelId: g!.modelId, pair: { light: '@deepseek/c', leaves: 'needed', limitUsd: null } })
  await say(service, s, 'Compare three bridge designs in detail, with all calculations. My key is sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH.')
  expect(a.said().length).toBeGreaterThan(0)
  expect(JSON.stringify(a.said())).not.toContain('sk-proj-abcdef')
})
it('doesn\'t carry a question on that a provider declined', async () => {
  const { service, ask } = await open(), a = await company({ a: { answer: () => ({ sse: [{ choices: [{ delta: {}, finish_reason: 'content_filter' }] }] }) } }), b = await company({ b: { answer: () => words('No') } })
  const m = await say(service, await chat(ask, (await group(ask, [a, b])).modelId), 'Go')
  expect(m).toMatchObject({ state: 'failed', error: 'Place 1 declined to answer this.' })
  expect(b.said()).toHaveLength(0)
})
it('waits a short time by itself, and shows until when', async () => {
  const { service, ask } = await open(), seen: (string | null)[] = []
  service.onPush((topic, d) => { if (topic === 'connections') seen.push((d as Push['connections']).groups[0]?.waiting ?? null) })
  const a = await company({ a: { answer: (n) => (n === 1 ? limit(1) : words('Back.')) } }), b = await company({ b: { answer: () => limit(3_600) } })
  const started = Date.now(), m = await say(service, await chat(ask, (await group(ask, [a, b])).modelId), 'Go')
  expect(m).toMatchObject({ state: 'done', text: 'Back.' })
  expect(Date.now() - started).toBeGreaterThan(1_000)
  expect(seen.some((w) => w !== null)).toBe(true)
  await until(() => seen.at(-1) === null)
  expect([a.said().length, b.said().length]).toEqual([2, 1])
})
it('says when it goes on, and asks nobody before that, also after a restart', async () => {
  const one = await open(), a = await company({ a: { answer: () => limit(7_200) } }), b = await company({ b: { answer: () => limit(3_600) } })
  const g = await group(one.ask, [a, b]), s = await chat(one.ask, g.modelId), m = await say(one.service, s, 'Go')
  expect(m.state).toBe('failed')
  expect(m.error).toMatch(/^All models of Free are at their limit right now\. The first one can go on (at|tomorrow at) \d\d:\d\d: b at Place 2\.$/)
  await one.close()
  const two = await open()
  expect(await states(two.ask)).toEqual(['resting', 'resting'])
  expect((await say(two.service, s, 'Now?')).state).toBe('failed')
  expect([a.said().length, b.said().length]).toEqual([1, 1])
})
it('waits as long as it takes when the user wants that, and stops at once when told to', async () => {
  const { service, ask } = await open(), a = await company({ a: { answer: () => limit(7_200) } }), s = await chat(ask, (await group(ask, [a], { waits: true })).modelId)
  await ask['chat.send']({ sessionId: s.id, text: 'Go' })
  await until(() => service.connector.groups.list()[0]!.waiting !== null)
  expect(Date.parse(service.connector.groups.list()[0]!.waiting!) - Date.now()).toBeGreaterThan(7_000_000)
  await ask['chat.stop']({ sessionId: s.id })
  await until(() => service.sessions.get(s.id).state === 'idle')
  expect(service.connector.groups.list()[0]!.waiting).toBeNull()
  expect(service.sessions.messages(s.id).at(-1)!.state).toBe('stopped')
})
it('shortens the conversation when only a smaller one is left, and goes on', async () => {
  const { service, ask } = await open(), long = 'The harbour of Lima was busy that morning. '.repeat(700)
  const large = await company({ large: { window: 131_072, answer: (n) => (n < 5 ? words(`${long} ${n}`) : limit(7_200)) } })
  const small = await company({ small: { window: 32_768, answer: (_, b) => (JSON.stringify(b.messages).includes('notes') || b.messages.length === 1 ? words('NOTES: they talked about Lima.') : words('Going on.')) } })
  const s = await chat(ask, (await group(ask, [large, small])).modelId)
  for (const t of ['a', 'b', 'c', 'd']) await say(service, s, t)
  const m = await say(service, s, 'And now?')
  expect(m).toMatchObject({ state: 'done' })
  expect(m.stats!.by).toEqual(['small at Place 2'])
  // Everything the small one got fitted into it.
  for (const b of small.said()) expect(JSON.stringify(b.messages).length / 3.2).toBeLessThan(32_768)
})
it('learns how much one takes at once', async () => {
  const { service, ask } = await open()
  const a = await company({ a: { answer: (_, b) => (b.max_tokens > 7_000 ? { status: 413, json: { error: { message: `Request too large for model a on tokens per minute (TPM): Limit 8000, Requested ${b.max_tokens + 900}` } } } : words('Fits.')) } }), b = await company({ b: { answer: () => words('Other.') } })
  const s = await chat(ask, (await group(ask, [a, b])).modelId)
  expect((await say(service, s, 'Go')).text).toBe('Fits.')
  expect((await say(service, s, 'Go on')).text).toBe('Fits.')
  expect(a.said().length).toBe(3)
  expect(b.said()).toHaveLength(0)
  // Too long for it for good: the other one gets it, without a try.
  expect((await say(service, s, 'word '.repeat(9_000))).text).toBe('Other.')
  expect(a.said().length).toBe(3)
})
it('uses what the provider says about its limits, so that no request is wasted', async () => {
  const { service, ask } = await open(), left = (n: number): Record<string, string> => ({ 'x-ratelimit-limit-requests': '20', 'x-ratelimit-remaining-requests': String(n), 'x-ratelimit-reset-requests': '6h' })
  const a = await company({ a: { answer: (n) => words('A', left(2 - n)) } }), b = await company({ b: { answer: () => words('B') } }), s = await chat(ask, (await group(ask, [a, b])).modelId)
  const said: string[] = []
  for (const t of ['1', '2', '3', '4']) said.push((await say(service, s, t)).text)
  expect(said).toEqual(['A', 'A', 'B', 'B'])
  expect(a.said()).toHaveLength(2)
  expect((await ask['connections.list']()).groups[0]!.members[0]).toMatchObject({ state: 'resting', requests: { left: 0, of: 20 }, today: 2 })
})
it('speaks with Gemini: its own list, its signatures, and calls that another model made', async () => {
  const { service, ask } = await open(), sign = { extra_content: { google: { thought_signature: 'SIGNED' } } }
  const other = await company({ other: { answer: (n) => (n === 1 ? calls('read_file', { path: 'note.txt' }) : limit(3_600)) } })
  const g = await fakeProvider({
    '/v1beta/models': () => ({ json: { models: [{ name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', inputTokenLimit: 1_048_576, outputTokenLimit: 65_536, supportedGenerationMethods: ['generateContent'], thinking: true }, { name: 'models/gemini-embedding-2', supportedGenerationMethods: ['embedContent'] }, { name: 'models/gemini-3.8-flash-tts', supportedGenerationMethods: ['generateContent'] }] } }),
    '/v1beta/openai/chat/completions': (_, n) => (n === 1 ? calls('list_files', {}, sign) : words('Saffron.')),
  })
  closing.push(g.close)
  const made = await group(ask, [other, { address: `${g.origin}/v1beta/openai` }])
  expect(made.members[1]).toMatchObject({ label: 'Gemini 3.8 Flash', contextMax: 1_048_576, modelId: expect.stringMatching(/\/gemini-3\.8-flash$/) })
  expect(g.asked[0]!.headers['x-goog-api-key']).toBe('key-number-2')
  expect((await say(service, await code(ask, made.modelId), 'What is the code word?')).text).toBe('Saffron.')
  const sent = g.chats('/v1beta/openai/chat/completions').at(-1)!.messages.filter((m: any) => m.tool_calls).map((m: any) => m.tool_calls[0].extra_content.google.thought_signature)
  expect(sent).toEqual(['skip_thought_signature_validator', 'SIGNED'])
})
it('can be the strong one of a pair, and leaves the rest to the light one when everybody is used up', async () => {
  const { service, ask } = await open(), a = await company({ a: { answer: () => limit(7_200) } }), light = await company({ light: { answer: () => words('Alone.') } })
  const g = await group(ask, [a], { out: true })
  await ask['connections.add']({ kind: 'custom', name: 'Little', address: light.address, key: 'k' })
  const s = await chat(ask, g.modelId), lightId = (await ask['connections.list']()).models.find((m) => m.name === 'light')!.id
  await ask['sessions.update']({ id: s.id, pair: { light: lightId, leaves: 'needed', limitUsd: null } })
  const m = await say(service, s, 'Write a detailed plan for a bridge over the river, with every calculation and why, and compare three designs.')
  expect(m).toMatchObject({ state: 'done', text: 'Alone.' })
  expect(JSON.stringify(m.mix)).toContain('All models of Free are at their limit')
})
it('keeps groups in order when connections and models go', async () => {
  const { ask } = await open(), a = await company({ a: { window: 8_192, answer: () => words('') }, b: { answer: () => words('') } }), g = await group(ask, [a, await company({ c: { window: 1_000_000, answer: () => words('') } })])
  await ask['settings.set']({ mainModelId: g.modelId, roles: { chat: g.modelId, work: null } })
  const { models } = await ask['connections.list']()
  expect(models[0]).toMatchObject({ id: g.modelId, label: 'Free', connectionId: 'group', group: 3, contextMax: 1_000_000, price: null, where: 'here' })
  expect((await ask['tuning.locks']({ modelId: g.modelId })).holds!.find((h) => h.contextTokens === 131_072)).toEqual({ contextTokens: 131_072, members: 2 })
  await expect(Promise.resolve(ask['groups.save']({ name: ' free ', way: 'order', waits: false, members: [g.members[0]!.modelId] }))).rejects.toThrow('with this name')
  await expect(Promise.resolve(ask['groups.save']({ name: 'Two', way: 'order', waits: false, members: [g.modelId] }))).rejects.toThrow('can\'t be in a group')
  await expect(Promise.resolve(ask['groups.save']({ name: 'Two', way: 'order', waits: false, members: [] }))).rejects.toThrow('at least one')
  const changed = await ask['groups.save']({ id: g.id, name: 'Mine', way: 'turns', waits: true, members: g.members.map((m) => m.modelId).reverse() })
  expect(changed.groups).toHaveLength(1)
  expect(changed.groups[0]).toMatchObject({ id: g.id, name: 'Mine', way: 'turns', waits: true })
  expect(changed.groups[0]!.members.map((m) => m.label)).toEqual(['c', 'b', 'a'])
  const left = await ask['connections.remove']({ id: 'custom' })
  expect(left.groups[0]!.members.map((m) => m.label)).toEqual(['c'])
  await ask['groups.remove']({ id: g.id })
  expect(await ask['settings.get']()).toMatchObject({ mainModelId: null, roles: { chat: null } })
})
it('calls a model by its file and not by its folders, when the server only knows the file', async () => {
  const { service, ask } = await open(), id = 'C:/Users/me/models/Qwen3.5-4B-Q4_K_XL.gguf', a = await company({ [id]: { answer: () => words('Hi') } }), g = await group(ask, [a])
  expect(g.members[0]!.label).toBe('Qwen3.5-4B-Q4_K_XL')
  expect((await say(service, await chat(ask, g.modelId), 'Go')).stats!.by).toEqual(['Qwen3.5-4B-Q4_K_XL at Place 1'])
  expect(a.said()[0]!.model).toBe(id)
})
it('counts a free key as free, whatever a price list says', async () => {
  const { service, ask } = await open(), a = await company({ a: { answer: () => words('Hi') } })
  await ask['connections.add']({ kind: 'custom', name: 'Free place', address: a.address, key: 'k', free: true })
  const { connections, models } = await ask['connections.list']()
  expect(connections[0]).toMatchObject({ free: true })
  expect(models[0]!.price).toMatchObject({ input: 0, output: 0 })
  await ask['connections.update']({ id: 'custom', free: false })
  expect((await ask['connections.list']()).models[0]!.price).toBeNull()
  await say(service, await chat(ask, models[0]!.id), 'Go')
  expect(a.said()).toHaveLength(1)
})
