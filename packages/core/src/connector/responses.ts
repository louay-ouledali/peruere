import type { Turn } from '../engine/engine.ts'
import { serverEvents } from '../util/http.ts'
import { broken, getJson, levelsOf, post, Refused, refused, type Access, type Ask, type Found, type Wire } from './wire.ts'

/** OpenAI's own endpoint. Its newer models use tools and thinking together only here. Nothing is stored there (`store: false`), so earlier thinking is sent back in the sealed form OpenAI hands out. */
const auth = (at: Access): Record<string, string> => ({ authorization: `Bearer ${at.key ?? ''}` })
const ALL = ['none', 'low', 'medium', 'high', 'xhigh', 'max']
/** The list of models holds only names. The rest is from OpenAI's model pages, checked on 25 December 2026. */
const FACTS: [RegExp, { context: number; efforts: string[]; output?: number }][] = [
  [/^gpt-6\.[23]-astra|^gpt-6(\.[12])?-sol|^gpt-6-astra/, { context: 1_050_000, efforts: ALL.slice(1) }], [/^gpt-6\.1-terra|^gpt-6-luna|^gpt-5\.6-/, { context: 1_050_000, efforts: ALL }],
  [/^gpt-5\.(5|4)(-\d{4}|$)/, { context: 1_050_000, efforts: ALL.slice(0, 5) }], [/^gpt-5\.4-(mini|nano)|^gpt-5\.[12]/, { context: 400_000, efforts: ALL.slice(0, 5) }],
  [/^gpt-4\.1/, { context: 1_047_576, efforts: [], output: 32_768 }], [/^gpt-4o/, { context: 128_000, efforts: [], output: 16_384 }],
]
type Item = { type: string; id?: string; call_id?: string; name?: string; arguments?: string; [k: string]: unknown }

export const responses: Wire = {
  async models(at) {
    const { data = [] } = await getJson<{ data?: { id: string; created?: number }[] }>(at, `${at.address}/models`, auth(at))
    return data.filter((m) => /^(gpt-|o\d|chatgpt-)/.test(m.id) && !/audio|realtime|transcribe|tts|image|live|search|instruct|embedding/.test(m.id)).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)).map((m): Found => {
      const f = FACTS.find(([re]) => re.test(m.id))?.[1]
      const levels = f?.efforts.length ? levelsOf(f.efforts) : { off: null }
      return { name: m.id, label: m.id.replace(/^gpt-/, 'GPT-'), contextMax: f?.context ?? null, levels, tools: true, pictures: !!f, price: null, outputMax: f?.output ?? 128_000 }
    })
  },

  async chat(at, ask, on, signal) {
    const { model, turns, effort, extras, limit, keep, sessionId } = ask
    const level = model.levels[effort]
    const system = turns.filter((t) => t.role === 'system').map((t) => t.content).join('\n\n')
    const body = {
      model: model.name, ...(system ? { instructions: system } : {}), input: turns.flatMap((t) => items(ask, t)), stream: true, store: false, max_output_tokens: limit,
      ...(extras.tools ? { tools: extras.tools.map((t) => ({ type: 'function', name: t.function.name, description: t.function.description, parameters: t.function.parameters, strict: false })) } : {}),
      ...(level ? { reasoning: { effort: level, ...(level === 'none' ? {} : { summary: 'auto' }) }, include: ['reasoning.encrypted_content'] } : {}),
    }
    const send = (b: unknown): ReturnType<typeof post> => post(at, `${at.address}/responses`, auth(at), b, signal)
    // Some accounts may not see summaries of the thinking. The answer matters more.
    const r = await send(body).catch((e: unknown) => { if (e instanceof Refused && e.status === 400 && /summar/i.test(e.message)) return send({ ...body, reasoning: { effort: level } }); throw e })
    let text = '', thinking = ''
    const output: Item[] = []
    for await (const data of serverEvents(r.body)) {
      if (data === '[DONE]') break
      const e = JSON.parse(data) as { type: string; delta?: string; item?: Item; message?: string; code?: string; response?: { error?: { message?: string; code?: string } | null; incomplete_details?: { reason?: string } | null; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } } } }
      if (e.type === 'response.output_text.delta' || e.type === 'response.refusal.delta') { text += e.delta ?? ''; on({ text: e.delta }) }
      else if (e.type === 'response.reasoning_summary_text.delta') { thinking += e.delta ?? ''; on({ thinking: e.delta }) }
      else if (e.type === 'response.reasoning_summary_part.added' && thinking) { thinking += '\n\n'; on({ thinking: '\n\n' }) }
      else if (e.type === 'response.output_item.added' && e.item?.type === 'function_call') on({ acting: true })
      else if (e.type === 'response.output_item.done' && e.item) output.push(e.item)
      else if (e.type === 'error' || e.type === 'response.failed') throw refused(at, /rate_limit|quota/.test(e.code ?? e.response?.error?.code ?? '') ? 429 : 500, e.message ?? e.response?.error?.message ?? '')
      else if (e.type === 'response.completed' || e.type === 'response.incomplete') {
        const cut = e.type === 'response.incomplete'
        const calls = output.filter((i) => i.type === 'function_call' && i.name).map((i) => ({ id: i.call_id ?? '', tool: i.name!, input: i.arguments ?? '{}' }))
        if (cut && e.response?.incomplete_details?.reason === 'content_filter' && !text) throw Object.assign(new Refused(`${at.name} declined to answer this.`, 0), { declined: true as const })
        if (calls.length || output.some((i) => i.type === 'reasoning')) keep.put(sessionId + model.name, text, calls, output)
        const u = e.response?.usage, cached = u?.input_tokens_details?.cached_tokens ?? 0
        return { text, thinking, calls, cut, usd: null, usage: u ? { read: Math.max(0, (u.input_tokens ?? 0) - cached), cached, kept: u.input_tokens_details?.cache_write_tokens ?? 0, written: u.output_tokens ?? 0 } : null }
      }
    }
    throw broken(new Refused(`${at.name} stopped in the middle of the answer.`, 0))
  },
}

function items({ keep, sessionId, model }: Ask, t: Turn): unknown[] {
  if (t.role === 'system') return []
  if (t.role === 'tool') return [{ type: 'function_call_output', call_id: t.tool_call_id, output: t.content }]
  if (t.role === 'user') return [{ role: 'user', content: t.pictures ? [{ type: 'input_text', text: t.content }, ...t.pictures.map((p) => ({ type: 'input_image', image_url: `data:${p.type};base64,${p.data}` }))] : t.content }]
  const kept = keep.get<Item[]>(sessionId + model.name, t)
  // The app gives each call its own number, so the kept items get those too.
  if (kept) { let i = 0; return kept.map((x) => (x.type === 'function_call' ? { ...x, call_id: t.tool_calls?.[i++]?.id ?? x.call_id } : x)) }
  return [...(t.content.trim() ? [{ role: 'assistant', content: t.content }] : []), ...(t.tool_calls ?? []).map((c) => ({ type: 'function_call', call_id: c.id, name: c.function.name, arguments: c.function.arguments }))]
}
