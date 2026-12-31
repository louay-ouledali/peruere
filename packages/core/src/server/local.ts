import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { LOCAL_PORT, type Effort, type LocalDoor } from '@app/shared'
import type { Answer, Extras, Turn } from '../engine/engine.ts'
import { message } from '../util/text.ts'

interface Kept { on: boolean; port: number; /** Only its mark is kept, so nobody can read the key out of the files. */ mark: string | null }
export interface LocalOptions {
  read: () => Kept | null
  write: (k: Kept) => void
  onChange: (d: LocalDoor) => void
  /** Only models that run here. What costs money or leaves this computer isn't offered to other programs. */
  models: () => { id: string; name: string; at: string }[]
  ask: (modelId: string, turns: Turn[], effort: Effort | null, signal: AbortSignal, extras: Extras, onDelta: (d: { text?: string; thinking?: string }) => void) => Promise<Answer>
}
const MOST_BODY = 24 * 2 ** 20, AT_ONCE = 8
const markOf = (key: string): string => createHash('sha256').update(key).digest('hex')
class Wrong extends Error { code: number; constructor(code: number, text: string) { super(text); this.code = code } }

type Loose = Record<string, unknown>
const obj = (x: unknown): Loose | null => (x && typeof x === 'object' && !Array.isArray(x) ? x as Loose : null)
/** What the program sent, as this app speaks with its models. */
export function turnsOf(messages: unknown): Turn[] {
  if (!Array.isArray(messages) || !messages.length) throw new Wrong(400, 'messages is missing.')
  const all = messages.map((x): Turn => {
    const m = obj(x), role = m?.['role'] === 'developer' ? 'system' : m?.['role']
    if (!m || (role !== 'system' && role !== 'user' && role !== 'assistant' && role !== 'tool')) throw new Wrong(400, 'A message has no role that is known here.')
    const pictures: { type: string; data: string }[] = []
    const content = typeof m['content'] === 'string' ? m['content'] : Array.isArray(m['content']) ? m['content'].map((p) => {
      const o = obj(p)
      if (o?.['type'] === 'text') return String(o['text'] ?? '')
      const url = o?.['type'] === 'image_url' ? String(obj(o['image_url'])?.['url'] ?? '') : '', data = /^data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(url)
      // An address on the web would make this computer fetch something for another program.
      if (!data) throw new Wrong(400, 'Only texts and pictures as data can be sent here.')
      pictures.push({ type: data[1]!, data: data[2]! })
      return ''
    }).filter(Boolean).join('\n') : ''
    const calls = role === 'assistant' && Array.isArray(m['tool_calls']) ? m['tool_calls'].flatMap((c) => { const o = obj(c), f = obj(o?.['function']); return f ? [{ id: String(o!['id'] ?? ''), type: 'function' as const, function: { name: String(f['name'] ?? ''), arguments: String(f['arguments'] ?? '') } }] : [] }) : []
    return { role, content, ...(calls.length ? { tool_calls: calls } : {}), ...(role === 'tool' ? { tool_call_id: String(m['tool_call_id'] ?? '') } : {}), ...(role === 'user' && pictures.length ? { pictures } : {}) }
  })
  // Many models take only one of these, and only as the first.
  const rules = all.filter((t) => t.role === 'system').map((t) => t.content).filter(Boolean).join('\n\n')
  return [...(rules ? [{ role: 'system' as const, content: rules }] : []), ...all.filter((t) => t.role !== 'system')]
}
function extrasOf(b: Loose): Extras {
  const room = Number(b['max_completion_tokens'] ?? b['max_tokens']), tools = Array.isArray(b['tools']) && b['tool_choice'] !== 'none' ? b['tools'].flatMap((t) => { const f = obj(obj(t)?.['function']); return typeof f?.['name'] === 'string' ? [{ type: 'function' as const, function: { name: f['name'], description: String(f['description'] ?? ''), parameters: f['parameters'] ?? { type: 'object', properties: {} } } }] : [] }) : []
  return { ...(tools.length ? { tools } : {}), ...(Number.isInteger(room) && room > 0 ? { room } : {}), ...(b['temperature'] === 0 ? { exact: true } : {}) }
}
const EFFORT: Record<string, Effort> = { none: 'off', minimal: 'short', low: 'short', medium: 'low', high: 'high', xhigh: 'max' }

/** Other programs on this computer ask the models here, with a key. They get answers and nothing else: no chats, no files, no tools of the app. */
export class LocalModels {
  #o: LocalOptions
  #k: Kept
  #server: Server | null = null
  #problem: string | null = null
  #used: string | null = null
  #open = new Set<AbortController>()
  /** One change after the other, so a quick on and off ends as the last click said. */
  #turn: Promise<unknown> = Promise.resolve()
  constructor(o: LocalOptions) { this.#o = o; this.#k = o.read() ?? { on: false, port: LOCAL_PORT, mark: null } }
  async begin(): Promise<void> { if (this.#k.on) await this.#line(() => this.#listen()) }
  get(): LocalDoor { const { on, port, mark } = this.#k; return { on, port, key: !!mark, address: `http://127.0.0.1:${port}/v1`, ...(on && this.#problem ? { problem: this.#problem } : {}), ...(this.#used ? { used: this.#used } : {}) } }
  async set(c: { on?: boolean; port?: number }): Promise<LocalDoor & { newKey?: string }> {
    const newKey = c.on && !this.#k.mark ? this.#make() : undefined
    this.#k = { ...this.#k, ...(c.on !== undefined ? { on: c.on } : {}), ...(c.port !== undefined ? { port: c.port } : {}) }
    this.#o.write(this.#k)
    await this.#line(async () => { await this.#shut(); if (this.#k.on) await this.#listen() })
    this.#o.onChange(this.get())
    return { ...this.get(), ...(newKey ? { newKey } : {}) }
  }
  key(): { newKey: string } { const newKey = this.#make(); for (const a of this.#open) a.abort(); this.#o.onChange(this.get()); return { newKey } }
  async close(): Promise<void> { await this.#line(() => this.#shut()) }

  #make(): string { const key = `sk-${randomBytes(24).toString('base64url')}`; this.#k = { ...this.#k, mark: markOf(key) }; this.#o.write(this.#k); return key }
  #line<T>(work: () => Promise<T>): Promise<T> { const now = this.#turn.then(work); this.#turn = now.catch(() => {}); return now }
  async #listen(): Promise<void> {
    const server = createServer((q, r) => { void this.#answer(q, r) }), { port } = this.#k
    this.#problem = null
    try { await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok) }); this.#server = server; server.on('error', (e) => console.error('local:', message(e))) } catch (e) { this.#problem = (e as { code?: string }).code === 'EADDRINUSE' ? `Another program uses the number ${port} already. Choose another one.` : (e as { code?: string }).code === 'EACCES' ? `Windows doesn’t give out the number ${port}. Choose another one.` : message(e) }
  }
  async #shut(): Promise<void> { const s = this.#server; this.#server = null; this.#problem = null; for (const a of this.#open) a.abort(); if (s) { s.closeAllConnections(); await new Promise<void>((ok) => { s.close(() => ok()) }) } }

  #may(q: IncomingMessage): void {
    // A page in a browser always says where it comes from. A program doesn't.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(q.headers.host ?? '') || q.headers.origin !== undefined) throw new Wrong(403, 'Only programs on this computer may ask here.')
    const key = /^Bearer (\S+)$/i.exec(q.headers.authorization ?? '')?.[1] ?? '', a = Buffer.from(markOf(key)), b = Buffer.from(this.#k.mark ?? '')
    if (!key || a.length !== b.length || !timingSafeEqual(a, b)) throw new Wrong(401, 'The key is missing or wrong. A new one can be made in the settings of the app.')
  }
  async #answer(q: IncomingMessage, r: ServerResponse): Promise<void> {
    const abort = new AbortController(), json = (code: number, x: unknown): void => { if (!r.headersSent) r.writeHead(code, { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' }); r.end(JSON.stringify(x)) }
    try {
      this.#may(q)
      const at = (q.url ?? '').split('?')[0]!.replace(/\/$/, '')
      if (q.method === 'GET' && at === '/v1/models') { json(200, { object: 'list', data: this.#o.models().map((m) => ({ id: m.id, object: 'model', created: Math.floor(Date.parse(m.at) / 1_000) || 0, owned_by: 'local', name: m.name })) }); return }
      if (q.method !== 'POST' || at !== '/v1/chat/completions') throw new Wrong(404, 'Only /v1/models and /v1/chat/completions are here.')
      if (this.#open.size >= AT_ONCE) throw new Wrong(429, 'Too many questions at once. Try again when one is answered.')
      this.#open.add(abort)
      r.on('close', () => abort.abort())
      const b = obj(await body(q)), all = this.#o.models(), wanted = String(b?.['model'] ?? '')
      if (!b) throw new Wrong(400, 'This is no question that can be read.')
      const model = all.find((m) => m.id === wanted) ?? all.find((m) => m.name.toLowerCase() === wanted.toLowerCase())
      if (!model) throw new Wrong(404, `There is no model called ${wanted.slice(0, 100) || 'nothing'} here. There are: ${all.map((m) => m.id).join(', ') || 'none'}.`)
      const turns = turnsOf(b['messages']), stream = b['stream'] === true, id = `chatcmpl-${randomUUID()}`, created = Math.floor(Date.now() / 1_000), head = { id, created, model: model.id }
      this.#used = new Date().toISOString()
      const send = (delta: object, finish: string | null = null): void => { if (!r.headersSent) r.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); r.write(`data: ${JSON.stringify({ ...head, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`) }
      const answer = await this.#o.ask(model.id, turns, EFFORT[String(b['reasoning_effort'])] ?? null, abort.signal, extrasOf(b), stream ? (d) => { if (d.thinking) send({ reasoning_content: d.thinking }); if (d.text) send({ content: d.text }) } : () => {})
      const calls = answer.calls.map((c) => ({ id: c.id || `call_${randomUUID()}`, type: 'function', function: { name: c.tool, arguments: c.input } })), finish = calls.length ? 'tool_calls' : answer.cut ? 'length' : 'stop'
      const read = answer.stats.readTokens + answer.stats.cachedTokens, usage = { prompt_tokens: read, completion_tokens: answer.stats.writtenTokens, total_tokens: read + answer.stats.writtenTokens }
      if (!stream) { json(200, { ...head, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: answer.text || (calls.length ? null : ''), ...(answer.thinking ? { reasoning_content: answer.thinking } : {}), ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: finish }], usage }); return }
      if (calls.length) send({ tool_calls: calls.map((c, index) => ({ index, ...c })) })
      send({}, finish)
      if (obj(b['stream_options'])?.['include_usage'] === true) r.write(`data: ${JSON.stringify({ ...head, object: 'chat.completion.chunk', choices: [], usage })}\n\n`)
      r.end('data: [DONE]\n\n')
    } catch (e) {
      if (r.destroyed) return
      const error = { error: { message: message(e), type: e instanceof Wrong && e.code < 500 ? 'invalid_request_error' : 'server_error' } }
      // In the middle of an answer there is no number any more to say it with.
      if (r.headersSent) r.end(`data: ${JSON.stringify(error)}\n\n`); else json(e instanceof Wrong ? e.code : 500, error)
    } finally { this.#open.delete(abort) }
  }
}
async function body(q: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = []
  let size = 0
  for await (const d of q) { size += (d as Buffer).length; if (size > MOST_BODY) throw new Wrong(413, 'This is too large.'); parts.push(d as Buffer) }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { throw new Wrong(400, 'This is no JSON.') }
}
