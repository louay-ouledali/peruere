import type { Effort } from '@app/shared'
import type { Turn } from '../engine/engine.ts'
import { serverEvents } from '../util/http.ts'
import { broken, getJson, levelsOf, parsed, post, Refused, refused, type Access, type Ask, type Found, type Level, type Wire } from './wire.ts'

/** Anthropic's own language. The key is an API key: a Claude subscription must not be used by other programs. */
const VERSION = '2026-10-21'
const auth = (at: Access): Record<string, string> => ({ 'x-api-key': at.key ?? '', 'anthropic-version': VERSION })
const DROP = 'thinking-binding-controls-2026-08-01'
/** Models that still answer without thinking. The model list doesn't say it. */
const CAN_SKIP = /^claude-(opus-4-[678]|opus-5$|sonnet-4-6|sonnet-5$|haiku-5-5|haiku-4-5)/
interface Can { supported?: boolean }
interface Entry { id: string; display_name?: string; max_input_tokens?: number | null; max_tokens?: number | null; capabilities?: { thinking?: Can & { types?: { adaptive?: Can; enabled?: Can } }; effort?: Can & Record<string, Can | boolean | undefined>; image_input?: Can } | null }
interface Block { type: string; text?: string; thinking?: string; signature?: string; id?: string; name?: string; input?: unknown; [k: string]: unknown }
interface Counted { input_tokens?: number | null; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null; output_tokens?: number | null }

/** Sessions whose earlier part was shortened. Claude's thinking is tied to what came before it, so it may drop what no longer fits. */
const shortened = new Set<string>()

export const claude: Wire = {
  async models(at) {
    const out: Found[] = []
    for (let after = '', page = 0; page < 10; page++) {
      const r = await getJson<{ data?: Entry[]; has_more?: boolean; last_id?: string | null }>(at, `${at.address}/v1/models?limit=100${after ? `&after_id=${encodeURIComponent(after)}` : ''}`, auth(at))
      out.push(...(r.data ?? []).map(found))
      if (!r.has_more || !r.last_id) break
      after = r.last_id
    }
    return out
  },

  async chat(at, ask, on, signal) {
    const { model, turns, extras, limit, keep, sessionId } = ask
    const system = turns.filter((t) => t.role === 'system').map((t) => t.content).join('\n\n')
    const once = { type: 'ephemeral' }
    const make = (drop: boolean): object => ({
      model: model.name, max_tokens: limit, stream: true, ...(system ? { system: [{ type: 'text', text: system, cache_control: once }] } : {}), cache_control: once, messages: messages(ask),
      ...(extras.tools ? { tools: extras.tools.map((t) => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters, eager_input_streaming: true })) } : {}), ...thinkingOf(ask, drop),
    })
    const send = (drop: boolean): ReturnType<typeof post> => post(at, `${at.address}/v1/messages`, { ...auth(at), ...(drop ? { 'anthropic-beta': DROP } : {}) }, make(drop), signal)
    const r = await send(shortened.has(sessionId)).catch((e: unknown) => {
      if (!(e instanceof Refused) || e.status !== 400 || shortened.has(sessionId) || !/different conversation|block_binding/.test(e.message)) throw e
      shortened.add(sessionId)
      return send(true)
    })
    const blocks: Block[] = [], json: string[] = []
    let text = '', thinking = '', stop: string | null = null, usage: Counted = {}
    for await (const data of serverEvents(r.body)) {
      const e = JSON.parse(data) as { type: string; index?: number; message?: { usage?: Counted }; content_block?: Block; delta?: { type?: string; text?: string; thinking?: string; signature?: string; partial_json?: string; stop_reason?: string | null }; usage?: Counted; error?: { type?: string; message?: string } }
      const i = e.index ?? 0, b = blocks[i]
      if (e.type === 'error') throw refused(at, e.error?.type === 'overloaded_error' ? 529 : e.error?.type === 'rate_limit_error' ? 429 : 500, e.error?.message ?? '')
      if (e.type === 'message_start') usage = { ...e.message?.usage }
      else if (e.type === 'content_block_start' && e.content_block) {
        blocks[i] = { ...e.content_block }; json[i] = ''
        if (e.content_block.type === 'tool_use') on({ acting: true })
        if (e.content_block.type === 'text' && text) { text += '\n\n'; on({ text: '\n\n' }) }
      } else if (e.type === 'content_block_delta' && b) {
        const d = e.delta!
        if (d.type === 'text_delta') { b.text = (b.text ?? '') + d.text; text += d.text; on({ text: d.text }) }
        else if (d.type === 'thinking_delta' && d.thinking) { b.thinking = (b.thinking ?? '') + d.thinking; thinking += d.thinking; on({ thinking: d.thinking }) }
        else if (d.type === 'signature_delta') b.signature = (b.signature ?? '') + d.signature
        else if (d.type === 'input_json_delta') json[i] += d.partial_json ?? ''
      } else if (e.type === 'message_delta') {
        stop = e.delta?.stop_reason ?? stop
        for (const [k, v] of Object.entries(e.usage ?? {})) if (typeof v === 'number') usage[k as keyof Counted] = v
      } else if (e.type === 'message_stop') break
    }
    if (!stop) throw broken(new Refused(`${at.name} stopped in the middle of the answer.`, 0))
    if (stop === 'refusal') throw Object.assign(new Refused('Claude declined to answer this. Say it in another way, or choose another model.', 0), { declined: true as const })
    const calls = blocks.flatMap((b, i) => (b?.type === 'tool_use' ? [{ id: b.id ?? '', tool: b.name ?? '', input: json[i] || JSON.stringify(b.input ?? {}) }] : []))
    keep.put(sessionId + model.name, text, calls, blocks.filter(Boolean).map((b, i) => (b.type === 'tool_use' ? { ...b, input: parsed(json[i] || '{}') } : b)))
    const kept = usage.cache_creation_input_tokens ?? 0
    return { text, thinking, calls, cut: stop === 'max_tokens' || stop === 'model_context_window_exceeded', usd: null, usage: { read: (usage.input_tokens ?? 0) + kept, cached: usage.cache_read_input_tokens ?? 0, kept, written: usage.output_tokens ?? 0 } }
  },
}

function found(m: Entry): Found {
  const c = m.capabilities, adaptive = c?.thinking?.types?.adaptive?.supported, skip = CAN_SKIP.test(m.id)
  const words = ['low', 'medium', 'high', 'xhigh', 'max'].filter((w) => (c?.effort?.[w] as Can | undefined)?.supported)
  const levels: Partial<Record<Effort, Level>> = adaptive ? { ...(skip ? { off: false } : {}), ...levelsOf(words, false), ...(words.length ? {} : { high: true }) } : c?.thinking?.types?.enabled?.supported ? { off: null, high: true } : { off: null }
  return { name: m.id, label: m.display_name ?? m.id, contextMax: m.max_input_tokens ?? 200_000, levels, tools: true, pictures: c?.image_input?.supported ?? false, price: null, outputMax: m.max_tokens ?? 32_000 }
}
function thinkingOf({ model, effort, limit }: Ask, drop: boolean): object {
  const level = model.levels[effort]
  if (level === null || level === undefined) return {}
  if (level === false) return { thinking: { type: 'disabled' } }
  // The older small model takes a fixed number of tokens instead of an effort.
  if (/haiku-4-5/.test(model.name)) return { thinking: { type: 'enabled', budget_tokens: Math.max(1_024, Math.min(16_000, Math.floor(limit / 2))) } }
  return { thinking: { type: 'adaptive', display: 'summarized', ...(drop ? { block_binding: { prefix_mismatch_behavior: 'drop_block' } } : {}) }, ...(typeof level === 'string' ? { output_config: { effort: level } } : {}) }
}
/** Results of tools go into one message of the user, together with what the user says next. */
function messages({ turns, keep, sessionId, model }: Ask): { role: string; content: Block[] }[] {
  const out: { role: string; content: Block[] }[] = []
  const push = (role: string, content: Block[]): void => { const last = out.at(-1); if (!content.length) return; if (last?.role === role) last.content.push(...content); else out.push({ role, content: [...content] }) }
  for (const t of turns) {
    if (t.role === 'system') continue
    if (t.role === 'tool') push('user', [{ type: 'tool_result', tool_use_id: t.tool_call_id, content: t.content || '(empty)' }])
    else if (t.role === 'user') push('user', t.content.trim() ? [{ type: 'text', text: t.content }, ...(t.pictures ?? []).map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.type, data: p.data } }))] : [])
    else push('assistant', said(keep.get<Block[]>(sessionId + model.name, t), t))
  }
  return out
}
function said(kept: Block[] | undefined, t: Turn): Block[] {
  if (kept) { let i = 0; return kept.filter((b) => b.type !== 'text' || b.text?.trim()).map((b) => (b.type === 'tool_use' ? { ...b, id: t.tool_calls?.[i++]?.id ?? b.id } : b)) }
  return [...(t.content.trim() ? [{ type: 'text', text: t.content }] : []), ...(t.tool_calls ?? []).map((c) => ({ type: 'tool_use', id: c.id, name: c.function.name, input: parsed(c.function.arguments) }))]
}
