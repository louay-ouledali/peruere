import type { Balance, Price } from '@app/shared'
import { withPictures, type Turn } from '../engine/engine.ts'
import { serverEvents } from '../util/http.ts'
import { whereIs } from './providers.ts'
import { broken, getJson, levelsOf, post, Refused, refused, type Access, type Ask, type Found, type Wire } from './wire.ts'

/** llama.cpp names a model by the file it came from, with all its folders. People want the name of the file. */
const plainName = (id: string): string => (/\.gguf$/i.test(id) ? id.split(/[\\/]/).at(-1)!.slice(0, -5) : id)

/** The language most servers understand: OpenRouter, DeepSeek, Mistral, LM Studio, vLLM and many more. Each has small habits of its own. */
const auth = (at: Access): Record<string, string> => (at.key ? { authorization: `Bearer ${at.key}` } : {})
interface Entry {
  id: string; name?: string; context_length?: number; max_model_len?: number; max_context_length?: number; context_window?: number; max_completion_tokens?: number; meta?: { n_ctx_train?: number; n_ctx?: number }
  architecture?: { input_modalities?: string[]; output_modalities?: string[] }; pricing?: Record<string, string | undefined>; top_provider?: { max_completion_tokens?: number | null }; supported_parameters?: string[]
  reasoning?: { mandatory?: boolean; supported_efforts?: string[] | null }; capabilities?: { completion_chat?: boolean; function_calling?: boolean; vision?: boolean }; aliases?: string[]; archived?: boolean
}
interface Details { type?: string; text?: string; summary?: string }
interface Delta { content?: string | { type: string; text?: string; thinking?: { text?: string }[] }[] | null; reasoning_content?: string | null; reasoning?: string | null; reasoning_details?: Details[]; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string }; extra_content?: unknown }[] }
interface Counted { prompt_tokens?: number; completion_tokens?: number; cost?: number | null; prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } | null; prompt_cache_hit_tokens?: number }

export const completions: Wire = {
  async models(at) {
    if (atGoogle(at)) return googleModels(at)
    if (atCloudflare(at)) return cloudflareModels(at)
    const r = await getJson<{ data?: Entry[] } | Entry[]>(at, `${at.address}/models`, auth(at))
    // OpenRouter's list is public, so a wrong key would only show at the first message.
    if (at.kind === 'openrouter') await getJson(at, `${at.address}/key`, auth(at))
    const list = Array.isArray(r) ? r : r.data
    if (!Array.isArray(list)) throw new Refused(`${at.name} doesn't list its models the way the app expects. Is the address right? It often ends in /v1.`, 200)
    // Batch models answer hours later, so they are of no use in a conversation.
    return list.filter((m) => m.id && !m.archived && !(at.kind === 'openrouter' && m.id.endsWith(':batch')) && m.capabilities?.completion_chat !== false && (m.architecture?.output_modalities?.includes('text') ?? true) && !(at.kind === 'mistral' && /embed|moderation|ocr|transcribe|tts/.test(m.id))).map((m): Found => ({
      name: m.id, label: m.name ?? plainName(m.id), contextMax: m.context_length ?? m.max_model_len ?? m.max_context_length ?? m.context_window ?? m.meta?.n_ctx ?? m.meta?.n_ctx_train ?? (at.kind === 'deepseek' ? 1_000_000 : null),
      levels: levels(at, m), tools: m.supported_parameters?.includes('tools') ?? m.capabilities?.function_calling ?? true, pictures: m.architecture?.input_modalities?.includes('image') ?? m.capabilities?.vision ?? false, price: pricing(m.pricing), outputMax: m.top_provider?.max_completion_tokens ?? m.max_completion_tokens ?? null,
    }))
  },

  async chat(at, ask, on, signal) {
    const { model, turns, extras, limit, keep, sessionId } = ask
    const body = { model: model.name, messages: turns.map((t) => turn(at, ask, t)), stream: true, ...(at.kind === 'openrouter' || at.kind === 'mistral' ? {} : { stream_options: { include_usage: true } }), max_tokens: limit, ...(extras.tools ? { tools: extras.tools } : {}), ...effort(at, ask) }
    const company = at.kind === 'company'
    const headers = auth(at)
    if (company && extras.bot) headers['x-peruere-by'] = 'bot'
    const send = (b: unknown): ReturnType<typeof post> => post(at, `${at.address}/chat/completions`, headers, b, signal)
    // DeepSeek insists on its earlier thinking. After a restart that is gone, so then it goes on without thinking.
    // A short answer to the app itself, such as notes. A thinking model on an own server would use up all the room for it before the first word. Not every server knows this wish.
    const brief = (company || (at.kind === 'custom' && whereIs(at.address) !== 'cloud')) && extras.room !== undefined && !extras.tools && model.levels[ask.effort] === null
    const r = await send(brief ? { ...body, reasoning_effort: 'none' } : body).catch((e: unknown) => {
      if (brief && e instanceof Refused && (e.status === 400 || e.status === 422)) return send(body)
      // Google wants its own signature at each call of a tool, and calls of another model have none.
      if (atGoogle(at) && e instanceof Refused && e.status === 400 && /signature/i.test(e.message)) return send({ ...body, messages: inWords(turns).map((t) => turn(at, ask, t)) })
      if (at.kind === 'deepseek' && e instanceof Refused && e.status === 400 && /reasoning_content/.test(e.message)) return send({ ...body, reasoning_effort: undefined, thinking: { type: 'disabled' } }); throw e })
    let text = '', thinking = '', finish: string | null = null, usage: Counted | null = null
    const calls: { id: string; tool: string; input: string }[] = [], signed: unknown[] = [], details: Details[] = []
    let begun = false
    const waiting = company ? (line: string) => {
      const match = /^waiting (\d+)$/.exec(line)
      const before = Number(match?.[1])
      if (!begun && before > 0 && Number.isSafeInteger(before)) on({ before })
    } : undefined
    for await (const data of serverEvents(r.body, waiting)) {
      if (data === '[DONE]') break
      const c = JSON.parse(data) as { error?: { message?: string; code?: number | string } | string; choices?: { finish_reason?: string | null; delta?: Delta }[]; usage?: Counted | null }
      if (c.error) {
        const message = typeof c.error === 'string' ? c.error : c.error.message ?? ''
        const code = typeof c.error === 'string' ? undefined : c.error.code
        throw refused(at, Number(code) || 500, message)
      }
      if (c.usage) usage = c.usage
      const d = c.choices?.[0]?.delta
      finish = c.choices?.[0]?.finish_reason ?? finish
      if (!d) continue
      if (d.tool_calls?.length) on({ acting: true })
      for (const piece of d.tool_calls ?? []) {
        const call = (calls[piece.index ?? 0] ??= { id: '', tool: '', input: '' })
        call.id ||= piece.id ?? ''
        if (piece.extra_content) signed[piece.index ?? 0] = piece.extra_content
        call.tool += piece.function?.name ?? ''
        call.input += piece.function?.arguments ?? ''
      }
      if (d.reasoning_details) details.push(...d.reasoning_details)
      const parts = Array.isArray(d.content) ? d.content : []
      const t = (typeof d.content === 'string' ? d.content : parts.map((p) => p.text ?? '').join('')) || undefined
      const h = d.reasoning_content || d.reasoning || parts.map((p) => p.thinking?.map((x) => x.text ?? '').join('') ?? '').join('') || undefined
      if (!t && !h) continue
      begun = true
      text += t ?? ''; thinking += h ?? ''
      on({ text: t, thinking: h })
    }
    if (!finish) throw broken(new Refused(`${at.name} stopped in the middle of the answer.`, 0))
    const done = calls.filter((c) => c?.tool)
    if (finish === 'content_filter' && !text && !done.length) throw Object.assign(new Refused(`${at.name} declined to answer this.`, 0), { declined: true as const })
    if (details.length || thinking || signed.length) keep.put(sessionId + model.name, text, done, { details, thinking, signed })
    const cached = usage?.prompt_tokens_details?.cached_tokens ?? usage?.prompt_cache_hit_tokens ?? 0
    return { text, thinking, calls: done, cut: finish === 'length', usd: usage?.cost ?? null, usage: usage ? { read: Math.max(0, (usage.prompt_tokens ?? 0) - cached), cached, kept: usage.prompt_tokens_details?.cache_write_tokens ?? 0, written: usage.completion_tokens ?? 0 } : null }
  },

  async balance(at): Promise<Balance | null> {
    const now = new Date().toISOString()
    if (at.kind === 'deepseek') {
      const b = await getJson<{ balance_infos?: { currency: string; total_balance: string }[] }>(at, `${at.address}/user/balance`, auth(at))
      const one = b.balance_infos?.find((i) => Number(i.total_balance) > 0) ?? b.balance_infos?.[0]
      return one ? { left: { amount: Number(one.total_balance), currency: one.currency }, plan: null, limits: [], used: null, at: now } : null
    }
    if (at.kind !== 'openrouter') return null
    // The whole account only answers to some keys. The key itself always knows its own limit.
    const [{ data: key }, all] = await Promise.all([
      getJson<{ data: { limit: number | null; limit_remaining: number | null; usage_monthly?: number } }>(at, `${at.address}/key`, auth(at)),
      getJson<{ data: { total_credits: number; total_usage: number } }>(at, `${at.address}/credits`, auth(at)).catch(() => null),
    ])
    const left = [key.limit_remaining, all ? all.data.total_credits - all.data.total_usage : null].filter((n): n is number => typeof n === 'number')
    return { left: left.length ? { amount: Math.max(0, Math.min(...left)), currency: 'USD' } : null, plan: null, limits: [], used: typeof key.usage_monthly === 'number' ? { usd: key.usage_monthly, period: 'this month' } : null, at: now }
  },
}

function levels(at: Access, m: Entry): Found['levels'] {
  if (at.kind === 'deepseek') return { off: 'none', low: 'low', high: 'high', max: 'max' }
  if (at.kind === 'mistral') return /^zai-glm/.test(m.id) ? { low: 'low', high: 'high', max: 'max' } : /^mistral-large(-4|$)/.test(m.id) ? { low: 'low', high: 'high' } : /^mistral-(medium-(3-5|latest)|small-(4|2603|latest))/.test(m.id) ? { off: 'none', high: 'high' } : { off: null }
  if (at.kind !== 'openrouter' || !m.reasoning) return { off: null }
  const steps = levelsOf(m.reasoning.supported_efforts ?? [], !m.reasoning.mandatory)
  return steps.low || steps.high || steps.max ? steps : { ...steps, high: true }
}
function effort(at: Access, { model, effort: e }: Ask): object {
  const level = model.levels[e]
  if (level === null || level === undefined) return {}
  if (at.kind === 'openrouter') return { reasoning: typeof level === 'string' && level !== 'none' ? { effort: level } : { enabled: level === true } }
  if (at.kind === 'deepseek') return level === 'none' ? { thinking: { type: 'disabled' } } : { thinking: { type: 'enabled' }, reasoning_effort: level }
  return { reasoning_effort: level }
}
/** DeepSeek and OpenRouter want earlier thinking back, others don't know the field. */
function turn(at: Access, { keep, sessionId, model }: Ask, t: Turn): unknown {
  const { reasoning_content: thought, ...plain } = t
  if (t.role !== 'assistant') return withPictures(plain)
  const kept = keep.get<{ details: Details[]; thinking: string; signed?: unknown[] }>(sessionId + model.name, t)
  if (atGoogle(at)) return { ...plain, ...(plain.tool_calls ? { tool_calls: plain.tool_calls.map((c, i) => ({ ...c, extra_content: kept?.signed?.[i] ?? (kept ? undefined : UNSIGNED) })) } : {}) }
  if (at.kind === 'deepseek') return { ...plain, reasoning_content: thought ?? kept?.thinking ?? '' }
  if (at.kind === 'openrouter') return kept?.details.length ? { ...plain, reasoning_details: kept.details } : thought ? { ...plain, reasoning: thought } : plain
  // Companies refuse a field they don't know. A server of the user's own reads it or leaves it.
  return thought && (at.kind === 'company' || (at.kind === 'custom' && whereIs(at.address) !== 'cloud')) ? { ...plain, reasoning_content: thought } : plain
}
/** OpenRouter gives dollars per token as text. Below zero means that it depends on the model it picks. */
function pricing(p: Entry['pricing']): Price | null {
  const n = (s: string | undefined): number | null => { const v = Number(s); return s === undefined || !Number.isFinite(v) || v < 0 ? null : Math.round(v * 1e12) / 1e6 }
  const input = n(p?.prompt), output = n(p?.completion)
  if (input === null || output === null) return null
  const write = n(p?.input_cache_write)
  return { input, output, cached: n(p?.input_cache_read) ?? input, ...(write ? { kept: write } : {}) }
}

// Two well-known addresses that speak this language, but list their models in another one.

const atGoogle = (at: Pick<Access, 'address'>): boolean => /\/v1beta\/openai$/.test(at.address)
const atCloudflare = (at: Pick<Access, 'address'>): boolean => /\/accounts\/[^/]+\/ai\/v1$/.test(at.address)
/** Google's own word for a call that another model made. */
const UNSIGNED = { google: { thought_signature: 'skip_thought_signature_validator' } }
/** The same conversation with the calls of tools told in words. */
function inWords(turns: Turn[]): Turn[] {
  return turns.map((t): Turn => (t.role === 'tool' ? { role: 'user', content: `The tool answered:\n${t.content}` } : t.tool_calls ? { role: 'assistant', content: [t.content, ...t.tool_calls.map((c) => `I used the tool ${c.function.name} with ${c.function.arguments}`)].filter(Boolean).join('\n') } : t))
}
interface GoogleModel { name: string; displayName?: string; inputTokenLimit?: number; outputTokenLimit?: number; supportedGenerationMethods?: string[]; thinking?: boolean }
async function googleModels(at: Access): Promise<Found[]> {
  const { models = [] } = await getJson<{ models?: GoogleModel[] }>(at, `${at.address.replace(/\/openai$/, '')}/models?pageSize=1000`, at.key ? { 'x-goog-api-key': at.key } : {})
  return models.filter((m) => m.supportedGenerationMethods?.includes('generateContent') && !/embed|tts|image|audio|live|transcribe|translate|robotics|computer-use|aqa|veo|imagen|lyria/i.test(m.name)).map((m): Found => {
    const name = m.name.replace(/^models\//, '')
    return { name, label: m.displayName ?? name, contextMax: m.inputTokenLimit ?? null, levels: m.thinking ? { ...(/^gemini-2\.5-flash/.test(name) ? { off: 'none' } : {}), low: 'low', high: 'high' } : { off: null }, tools: true, pictures: true, price: null, outputMax: m.outputTokenLimit ?? null }
  })
}
async function cloudflareModels(at: Access): Promise<Found[]> {
  const { result = [] } = await getJson<{ result?: { name: string; properties?: { property_id: string; value: unknown }[] }[] }>(at, `${at.address.replace(/\/v1$/, '')}/models/search?task=Text%20Generation&per_page=100`, auth(at))
  return result.map((m): Found => {
    const said = (id: string): string | undefined => { const v = m.properties?.find((p) => p.property_id === id)?.value; return v === undefined ? undefined : String(v) }
    return { name: m.name, label: m.name.split('/').at(-1)!, contextMax: Number(said('context_window')) || null, levels: { off: null }, tools: said('function_calling') === 'true', pictures: said('vision') === 'true', price: null, outputMax: null }
  })
}
