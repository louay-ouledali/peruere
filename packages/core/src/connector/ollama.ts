import { EFFORTS } from '@app/shared'
import type { Balance, Effort, OllamaAccount, OllamaOffer } from '@app/shared'
import type { Turn } from '../engine/engine.ts'
import type { Runnable } from '../tuning/place.ts'
import { http, linesOf } from '../util/http.ts'
import { broken, getJson, levelsOf, parsed, post, Refused, refusal, refused, type Access, type Found, type Level, type Wire } from './wire.ts'

/**
 * Ollama, on this computer or in its cloud: both speak the same language. It says more about a model than any other
 * provider (window, thinking levels, tools, size), and its cloud says what is left of the credits.
 */
const auth = (at: Access): Record<string, string> => (at.key ? { authorization: `Bearer ${at.key}` } : {})
interface Tag { name: string; size?: number; remote_model?: string; remote_host?: string; capabilities?: string[]; details?: { parameter_size?: string; context_length?: number } }
interface Show { capabilities?: string[]; model_info?: Record<string, unknown>; thinking?: { values?: (boolean | string)[] }; remote_model?: string }

export const ollama: Wire = {
  async models(at) {
    const { models = [] } = await getJson<{ models?: Tag[] }>(at, `${at.address}/api/tags`, auth(at))
    const list = models.filter((m) => !m.capabilities || m.capabilities.includes('completion')).map((m): Found => {
      const cloud = at.kind === 'ollama-cloud' || !!m.remote_host || !!m.remote_model || /[:-]cloud$/.test(m.name)
      const size = /^([0-9]+(?:\.[0-9]+)?)\s*([BM])$/i.exec(m.details?.parameter_size?.trim() ?? '')
      const paramsB = size ? Number(size[1]) / (size[2]!.toUpperCase() === 'M' ? 1000 : 1) : null
      return { ...(paramsB ? { paramsB } : {}), name: m.name, label: m.name.replace(/:latest$/, ''), contextMax: m.details?.context_length || null, levels: m.capabilities?.includes('thinking') ? { off: false, high: true } : { off: null }, tools: m.capabilities?.includes('tools') ?? false, price: null, outputMax: null, bare: true, ...(at.kind === 'ollama' && cloud ? { cloud } : {}), ...(cloud ? {} : { bytes: m.size ?? 0 }) }
    })
    // On this computer asking is quick. In the cloud each model is asked when the user chooses it.
    if (at.kind !== 'ollama') return list
    const out: Found[] = []
    for (let i = 0; i < list.length; i += 6) out.push(...await Promise.all(list.slice(i, i + 6).map((m) => this.describe!(at, m).catch(() => m))))
    // A model that can't chat, for search or pictures only, is of no use here.
    return out.filter((m) => m.tools || !m.bare || m.contextMax !== null)
  },

  async describe(at, m) {
    const s = await getJson<Show>(at, `${at.address}/api/show`, auth(at), { model: m.name })
    if (s.capabilities && !s.capabilities.includes('completion')) return { ...m, bare: true, tools: false, contextMax: null }
    const info = s.model_info ?? {}
    const { bare: _, ...rest } = m
    // The key starts with the name of the architecture, which the cloud leaves empty.
    const context = Object.entries(info).find(([k]) => k.endsWith('.context_length'))?.[1]
    const contextMax = typeof context === 'number' ? context : null
    const levels = thinking(s.thinking?.values, s.capabilities?.includes('thinking') ?? false)
    const count = Number(info['general.parameter_count'])
    return { ...rest, ...(Number.isFinite(count) && count > 0 ? { paramsB: count / 1e9 } : {}), contextMax, levels, tools: s.capabilities?.includes('tools') ?? m.tools, pictures: s.capabilities?.includes('vision') ?? false, ...(m.bytes ? { shape: shapeOf(m, info, contextMax, Object.keys(levels) as Effort[]) } : {}) }
  },

  async chat(at, { model, turns, effort, extras, window, limit, idleMinutes }, on, signal) {
    const level = model.levels[effort]
    const local = !model.cloud && at.kind === 'ollama'
    const body = {
      model: model.name, messages: turns.map(turn(turns)), stream: true, ...(extras.tools ? { tools: extras.tools } : {}), ...(level === null || level === undefined ? {} : { think: level }),
      // Without a window Ollama takes a small one and silently forgets the start of the conversation.
      options: { num_predict: limit, ...(extras.exact ? { temperature: 0 } : {}), ...(local ? { num_ctx: window } : {}) }, ...(local ? { keep_alive: idleMinutes > 0 ? `${idleMinutes}m` : -1 } : {}),
    }
    const r = await post(at, `${at.address}/api/chat`, auth(at), body, signal)
    let text = '', think = ''
    const calls: { id: string; tool: string; input: string }[] = []
    for await (const line of linesOf(r.body)) {
      if (!line.trim()) continue
      const c = JSON.parse(line) as { error?: string; message?: { content?: string; thinking?: string; tool_calls?: { id?: string; function?: { name?: string; arguments?: unknown } }[] }; done?: boolean; done_reason?: string; prompt_eval_count?: number; prompt_eval_cached_count?: number; prompt_eval_duration?: number; eval_count?: number; eval_duration?: number }
      if (c.error) throw refused(at, 500, c.error)
      for (const t of c.message?.tool_calls ?? []) calls.push({ id: t.id ?? '', tool: t.function?.name ?? '', input: typeof t.function?.arguments === 'string' ? t.function.arguments : JSON.stringify(t.function?.arguments ?? {}) })
      const more = { text: c.message?.content || undefined, thinking: c.message?.thinking || undefined }
      if (more.text || more.thinking) { text += more.text ?? ''; think += more.thinking ?? ''; on(more) }
      if (!c.done) continue
      const cached = Math.min(c.prompt_eval_cached_count ?? 0, c.prompt_eval_count ?? 0)
      return { text, thinking: think, calls, cut: c.done_reason === 'length', usd: null, usage: { read: (c.prompt_eval_count ?? 0) - cached, cached, kept: 0, written: c.eval_count ?? 0 }, reading: (c.prompt_eval_duration ?? 0) / 1e9, writing: (c.eval_duration ?? 0) / 1e9 }
    }
    throw broken(new Refused(`${at.name} stopped in the middle of the answer.`, 0))
  },

  async balance(at) {
    type Limit = { remaining_percent: number; resets_at: string }
    const b = await getJson<{ included?: { balance_usd?: number; allowance_usd?: number; period?: { until: string }; session?: Limit; weekly?: Limit } | null; purchased?: { balance_usd?: number } | null }>(at, `${at.address}/api/balance`, auth(at))
    const used = await getJson<{ totals?: { usage_usd?: number } }>(at, `${at.address}/api/usage?range=30d`, auth(at)).catch(() => null)
    const i = b.included, plan = typeof i?.balance_usd === 'number' && i.allowance_usd ? { leftUsd: i.balance_usd, ofUsd: i.allowance_usd, until: i.period?.until ?? '' } : null
    const bought = b.purchased?.balance_usd
    const limits: Balance['limits'] = []
    if (i?.session) limits.push({ name: 'These few hours', leftPercent: i.session.remaining_percent, until: i.session.resets_at })
    if (i?.weekly) limits.push({ name: 'This week', leftPercent: i.weekly.remaining_percent, until: i.weekly.resets_at })
    return { left: plan || typeof bought === 'number' ? { amount: (plan?.leftUsd ?? 0) + (bought ?? 0), currency: 'USD' } : null, plan, limits, used: typeof used?.totals?.usage_usd === 'number' ? { usd: used.totals.usage_usd, period: 'the last 30 days' } : null, at: new Date().toISOString() }
  },
  version: async (at) => (await getJson<{ version?: string }>(at, `${at.address}/api/version`, auth(at))).version ?? null,
  loaded: async (at) => ((await getJson<{ models?: { name: string; size?: number; size_vram?: number; context_length?: number }[] }>(at, `${at.address}/api/ps`, auth(at))).models ?? []).map((m) => ({ name: m.name, contextTokens: m.context_length ?? null, bytes: m.size ?? 0, onCard: m.size_vram ?? 0 })),
}
/** Gives the memory back that a model holds. */
export async function unload(at: Access, name: string): Promise<void> { await getJson(at, `${at.address}/api/generate`, auth(at), { model: name, keep_alive: 0 }) }

export async function pictureResidency(at: Access, name: string, contextTokens: number, keepAlive: number | string, signal: AbortSignal): Promise<void> {
  const response = await http(`${at.address}/api/generate`, {
    headers: auth(at), body: { model: name, stream: false, options: { num_ctx: contextTokens }, keep_alive: keepAlive }, signal,
  })
  if (response.status !== 200) throw await refusal(at, response)
  await response.json()
}

/** Who is signed in. One that is not gets told where to do it. */
export async function account(at: Access): Promise<OllamaAccount> {
  const r = await http(`${at.address}/api/me`, { method: 'POST', headers: auth(at), body: {}, signal: AbortSignal.timeout(20_000) })
  const j = await r.json<{ name?: string; plan?: string; signin_url?: string }>()
  // Only pages of Ollama itself are opened.
  return r.status === 200 && j.name !== undefined ? { signedIn: true, ...(j.plan ? { plan: j.plan } : {}) } : { signedIn: false, ...(j.signin_url?.startsWith('https://ollama.com/') ? { signIn: j.signin_url } : {}) }
}
export async function offers(at: Access, here: ReadonlySet<string>): Promise<OllamaOffer[]> {
  const { recommendations = [] } = await getJson<{ recommendations?: { model: string; description?: string; context_length?: number; vram_bytes?: number }[] }>(at, `${at.address}/api/experimental/model-recommendations`, auth(at))
  return recommendations.map((m) => ({ name: m.model, about: m.description ?? '', cloud: /[:-]cloud$/.test(m.model), contextMax: m.context_length ?? null, bytes: m.vram_bytes ?? null, here: here.has(m.model) || here.has(`${m.model}:latest`) }))
}
/** Has Ollama fetch a model. A cloud model is only an entry in its list, so that takes a moment. */
export async function fetchModel(at: Access, name: string, on: (bytes: number, total: number) => void, signal: AbortSignal): Promise<void> {
  const r = await post(at, `${at.address}/api/pull`, auth(at), { model: name }, signal), parts = new Map<string, { done: number; total: number }>()
  for await (const line of linesOf(r.body)) {
    if (!line.trim()) continue
    const c = JSON.parse(line) as { status?: string; error?: string; digest?: string; total?: number; completed?: number }
    if (c.error) throw new Refused(/does not exist|not found/i.test(c.error) ? `Ollama has no model called ${name}. Look up its name at ollama.com/library.` : `Ollama could not get ${name}. It says: ${c.error.slice(0, 300)}`, 0)
    if (c.digest && c.total) { parts.set(c.digest, { done: c.completed ?? 0, total: c.total }); const all = [...parts.values()]; on(all.reduce((n, p) => n + p.done, 0), all.reduce((n, p) => n + p.total, 0)) }
    if (c.status === 'success') return
  }
  throw new Refused(`Ollama stopped before ${name} was there. Try again, it goes on where it was.`, 0)
}
export async function drop(at: Access, name: string): Promise<void> {
  const r = await http(`${at.address}/api/delete`, { method: 'DELETE', headers: auth(at), body: { model: name }, signal: AbortSignal.timeout(60_000) })
  if (r.status !== 200 && r.status !== 404) throw await refusal(at, r)
}

function thinking(values: (boolean | string)[] | undefined, can: boolean): Partial<Record<Effort, Level>> {
  if (!values?.length) return can ? { off: false, high: true } : { off: null }
  const words = values.filter((v): v is string => typeof v === 'string')
  const steps = levelsOf(words, words.includes('none'))
  if (values.includes(false)) steps.off = false
  if (values.includes(true) && !steps.high) steps.high = true
  return Object.keys(steps).length ? EFFORTS.reduce((o, e) => (e in steps ? { ...o, [e]: steps[e] } : o), {}) : { off: null }
}

/** Ollama finds a tool result by the name of the tool, and takes the arguments as an object. */
const turn = (all: Turn[]) => (t: Turn): unknown => {
  if (t.role === 'tool') return { role: 'tool', content: t.content, tool_name: all.flatMap((x) => x.tool_calls ?? []).findLast((c) => c.id === t.tool_call_id)?.function.name ?? '' }
  return { role: t.role, content: t.content, ...(t.pictures ? { images: t.pictures.map((p) => p.data) } : {}), ...(t.reasoning_content ? { thinking: t.reasoning_content } : {}), ...(t.tool_calls ? { tool_calls: t.tool_calls.map((c) => ({ function: { name: c.function.name, arguments: parsed(c.function.arguments) } })) } : {}) }
}

/** The size of a model the way the tuner wants it. Ollama tells only the outline, so the guesses lean to the careful side. */
function shapeOf(m: Found, info: Record<string, unknown>, contextMax: number | null, efforts: Effort[]): Runnable {
  const arch = String(info['general.architecture'] ?? '')
  const n = (key: string): number | null => { const v = info[`${arch}.${key}`]; return typeof v === 'number' && v > 0 ? v : null }
  const bytes = m.bytes ?? 0
  const layers = n('block_count') ?? 32, heads = n('attention.head_count'), width = n('embedding_length')
  const paramsB = Number(info['general.parameter_count'] ?? 0) / 1e9 || bytes / 0.6e9
  const each = n('attention.key_length') ?? (width && heads ? width / heads : null), value = n('attention.value_length') ?? each
  const perToken = each && value && (n('attention.head_count_kv') ?? heads) ? layers * (n('attention.head_count_kv') ?? heads)! * (each + value) * 2 : Math.max(20_000, paramsB * 6_000)
  const experts = n('expert_count'), used = n('expert_used_count')
  // Nearly everything in a mixture of experts is experts. The exact split is in the file, which Ollama doesn't show.
  const expertBytes = experts ? Math.round(bytes * 0.9) : 0
  return { id: '', name: m.label, layout: { layers, denseBytes: bytes - expertBytes, expertBytes, lookupBytes: 0 }, contextMax: contextMax ?? 8_192, kvBytesPerToken: perToken, kvFixedBytes: 0.3e9, efforts, paramsB, activeParamsB: experts ? paramsB * (0.1 + 0.9 * Math.min(1, (used ?? 8) / experts)) : paramsB, drafts: 'none' }
}
