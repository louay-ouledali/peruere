/** Made-up connections and groups, to look at the screens for them. Nobody outside is asked, and no key is real. Saving, taking out and "Ask again" change the made-up state. */
import type { Connected, ConnectedModel, Connection, EventBody, Group, GroupMember, LockGrid, Provider } from '@app/shared'
import type { Service } from '../../core/src/service.ts'
import { fakeProvider, type Said } from '../../core/test/connector/fake-provider.ts'

const later = (minutes: number): string => new Date(Date.now() + minutes * 60_000).toISOString()
const nine = (): string => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.toISOString() }
const NO = { usd: 0, reportedUsd: 0, calls: 0, unpriced: 0 }
const at = (id: string, name: string, kind: Connection['kind'], models: number, shown: number, more: Partial<Connection> = {}): Connection => ({ id, kind, name, address: 'https://example.org/v1', where: 'cloud', hasKey: true, free: true, state: 'ok', models, shown, balance: null, month: NO, ...more })
const CONNECTIONS: Connection[] = [at('groq', 'Groq', 'custom', 3, 2), at('gemini', 'Google Gemini', 'custom', 2, 1), at('gemini2', 'Google Gemini 2', 'custom', 2, 0), at('router', 'OpenRouter', 'openrouter', 80, 2, { free: false, month: { ...NO, usd: 0.42, calls: 31 } }), at('own', 'My server', 'custom', 1, 1, { where: 'network', hasKey: false, address: 'http://192.168.1.20:8080/v1' })]
const model = (connectionId: string, name: string, label: string, contextMax: number | null, shown = false, more: Partial<ConnectedModel> = {}): ConnectedModel => ({ id: `@${connectionId}/${name}`, connectionId, name, label, where: connectionId === 'own' ? 'network' : 'cloud', contextMax, efforts: ['off', 'low', 'high'], tools: true, sees: false, price: { input: 0, cached: 0, output: 0 }, priceFrom: 'user', bytes: null, shown, ...more })
const MODELS: ConnectedModel[] = [
  model('groq', 'gpt-oss-120b', 'gpt-oss-120b', 131_072, true), model('groq', 'qwen3-32b', 'Qwen3 32B', 131_072, true), model('groq', 'small', 'A small one for chats', 8_192, false, { tools: false }),
  model('gemini', 'flash', 'Gemini 3.8 Flash', 1_048_576, true, { sees: true }), model('gemini', 'lite', 'Gemini 3.8 Flash-Lite', 1_048_576, false, { sees: true }), model('gemini2', 'flash', 'Gemini 3.8 Flash', 1_048_576, false, { sees: true }), model('gemini2', 'lite', 'Gemini 3.8 Flash-Lite', 1_048_576, false, { sees: true }),
  model('router', 'glm', 'GLM 5 with a rather long name (free)', 65_536, true), model('router', 'big', 'A paid model', 262_144, true, { price: { input: 1.2, cached: 0.2, output: 4.8 } }), ...Array.from({ length: 78 }, (_, i) => model('router', `m${i}`, `Model ${i + 1}`, 32_768)),
  model('own', 'gemma', 'Gemma 4 27B', 32_768, true, { price: null }),
]
const PROVIDER: Provider['known'] = [
  { name: 'Google Gemini', address: 'https://generativelanguage.googleapis.com/v1beta/openai', keyPage: 'https://aistudio.google.com/apikey' }, { name: 'Groq', address: 'https://api.groq.com/openai/v1', keyPage: 'https://console.groq.com/keys' },
  { name: 'Cloudflare Workers AI', address: 'https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1', keyPage: 'https://dash.cloudflare.com/profile/api-tokens' },
]
type More = Partial<GroupMember>
const member = (id: string, more: More = {}): GroupMember => { const m = MODELS.find((x) => x.id === id)!; return { modelId: id, label: m.label, connectionId: m.connectionId, connection: CONNECTIONS.find((c) => c.id === m.connectionId)!.name, where: m.where, contextMax: m.contextMax, state: 'ready', why: null, until: null, requests: null, tokens: null, today: 0, ...more } }
const FIVE = ['@groq/gpt-oss-120b', '@gemini/flash', '@gemini2/flash', '@router/glm', '@own/gemma']
const room = (left: number, of: number, until: string) => ({ left, of, until }), day = (): More => ({ state: 'resting', why: 'Its limit for today is reached', until: nine() })
const usual = (): More[] => [{ today: 212, requests: room(788, 1_000, nine()), tokens: room(5_200, 8_000, later(0.6)) }, { today: 41 }, { today: 38 }, { today: 12, requests: room(38, 50, nine()) }, { today: 0 }]
const STATES: Record<string, () => { members: More[]; waiting?: string }> = {
  ready: () => ({ members: usual() }),
  resting: () => ({ members: usual().map((m, i) => (i === 1 ? { ...m, ...day() } : m)) }),
  waiting: () => ({ waiting: later(14), members: usual().map((m, i) => (i === 0 ? { ...m, state: 'resting', why: 'It takes no more requests in this minute', until: later(14), requests: null, tokens: null } : i === 4 ? { ...m, state: 'resting', why: 'It could not be reached', until: later(20) } : { ...m, ...day() })) }),
  stuck: () => ({ members: usual().map((m, i) => (i === 2 ? { ...m, state: 'stuck', why: 'Google Gemini 2 does not accept this key', today: 0 } : i === 3 ? { ...m, state: 'gone', why: 'OpenRouter no longer offers it', requests: null } : m)) }),
}
let groups: Group[] = [], shared: Service | null = null
const listed = (g: Group): ConnectedModel => ({ ...model('group', g.id, g.name, Math.max(0, ...g.members.map((m) => m.contextMax ?? 0)) || null, true), id: g.modelId, where: 'cloud', sees: g.members.some((m) => MODELS.find((x) => x.id === m.modelId)?.sees), group: g.members.length })
const now = (): Connected => ({ connections: CONNECTIONS, groups, models: [...groups.map(listed), ...MODELS.filter((m) => m.shown)] })
const tell = (): Connected => { shared!.push('connections', now()); return now() }
const grid = (modelId: string): LockGrid => {
  const contexts = [16_384, 32_768, 65_536, 131_072, 262_144, 1_048_576], efforts = ['off', 'low', 'high'] as LockGrid['efforts'], g = groups.find((x) => x.modelId === modelId)
  return { measure: 'none', modelId, patience: 'balanced', overload: false, efforts, contexts, cells: efforts.flatMap((effort) => contexts.map((contextTokens) => ({ effort, contextTokens, state: 'open', usd: 0 }) as LockGrid['cells'][number])), ...(g ? { holds: contexts.map((contextTokens) => ({ contextTokens, members: g.members.filter((m) => (m.contextMax ?? 32_768) >= contextTokens).length })) } : {}) }
}

/** Puts the group "Free" into one of the four states. `none` shows the page before there is a group. */
export async function group(s: Service, name: string): Promise<void> {
  if (!shared) {
    shared = s
    const h = s.handlers, real = h['tuning.locks'], providers = await h['connections.providers']()
    h['connections.providers'] = () => providers.map((p) => (p.kind === 'custom' ? { ...p, known: PROVIDER } : p))
    h['connections.list'] = now; h['connections.refresh'] = now
    h['connections.models'] = ({ id }) => MODELS.filter((m) => m.connectionId === id)
    h['connections.add'] = () => { throw new Error('This key was not accepted.') }
    h['connections.update'] = ({ id, free }) => { const c = CONNECTIONS.find((x) => x.id === id)!; if (free !== undefined) Object.assign(c, { free }); return tell() }
    h['tuning.locks'] = (q) => (q.modelId.startsWith('@') ? grid(q.modelId) : real(q))
    h['groups.save'] = ({ id, members, ...rest }) => {
      const old = groups.find((g) => g.id === id), gid = id ?? `g${groups.length + 1}`
      const next: Group = { id: gid, modelId: `@group/${gid}`, waiting: old?.waiting ?? null, ...rest, members: members.map((m) => old?.members.find((x) => x.modelId === m) ?? member(m)) }
      groups = old ? groups.map((g) => (g === old ? next : g)) : [...groups, next]
      return tell()
    }
    h['groups.remove'] = ({ id }) => { groups = groups.filter((g) => g.id !== id); return tell() }
    h['groups.wake'] = ({ id, modelId }) => { groups = groups.map((g) => (g.id === id ? { ...g, members: g.members.map((m) => (m.modelId === modelId ? { ...m, state: 'ready', why: null, until: null } : m)) } : g)); return tell() }
  }
  const state = STATES[name]?.()
  groups = state ? [{ id: 'g1', modelId: '@group/g1', name: 'Free', way: 'turns', waits: true, waiting: state.waiting ?? null, members: FIVE.map((id, i) => member(id, state.members[i])) }] : []
  tell()
}
/** Two chats with the group: one with three answers, one whose answer waits. */
export function chats(s: Service): { done: string; waits: string } {
  const make = (title: string): string => { const { id } = s.sessions.create({ kind: 'chat', modelId: '@group/g1' }); s.sessions.update(id, { title }); return id }
  const put = (id: string, ...all: EventBody[]): void => { for (const e of all) s.log.append(id, e) }
  const ask = (id: string, n: number, text: string): EventBody[] => [{ type: 'message.user', messageId: `u${n}${id}`, text, from: 'window' }, { type: 'answer.started', messageId: `a${n}${id}`, modelId: '@group/g1', effort: 'low' }]
  const stats = (by: string[], sentTo: string[]) => ({ readTokens: 900, cachedTokens: 0, writtenTokens: 240, readPerSecond: 0, writePerSecond: 92, seconds: 7, by, sentTo, cost: { usd: 0, from: 'estimate' as const } })
  const done = make('Why leaves turn red'), waits = make('A plan for the garden')
  put(done, ...ask(done, 1, 'Why do leaves turn red in autumn?'), { type: 'answer.done', messageId: `a1${done}`, text: 'The green goes first, because the tree takes its chlorophyll back. What stays are yellow colours, and many trees make a red one on top.', thinking: '', stats: stats(['gpt-oss-120b at Groq'], ['Groq']) })
  put(done, ...ask(done, 2, 'Which trees do that most?'), { type: 'answer.done', messageId: `a2${done}`, text: 'Maples, red oaks and wild cherries.', thinking: '', stats: stats(['gpt-oss-120b at Groq', 'Gemini 3.8 Flash at Google Gemini', 'Gemini 3.8 Flash at Google Gemini 2', 'Gemma 4 27B at My server'], ['Groq', 'Google Gemini', 'Google Gemini 2', 'My server']) })
  put(waits, ...ask(waits, 1, 'Make a plan for a small garden with shade.'))
  return { done, waits }
}

/** Two servers with one model each. The first answers once and the second twice, then each is at its limit for an hour. */
export async function companies(): Promise<string[]> {
  const say = (text: string): Said => ({ sse: [{ choices: [{ delta: { content: text } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 9 } }] }), full: Said = { status: 429, headers: { 'retry-after': '3600' }, json: { error: { message: 'Rate limit reached.' } } }
  const one = async (model: string, times: number): Promise<string> => { let n = 0; const p = await fakeProvider({ '/v1/models': () => ({ json: { data: [{ id: model, context_length: 131_072 }] } }), '/v1/chat/completions': () => (n++ < times ? say(`Words number ${n} of ${model}.`) : full) }); return `${p.origin}/v1` }
  return [await one('alpha', 1), await one('beta', 2)]
}
