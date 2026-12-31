import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { BRAND, type ChatsFrom, type EventBody, type FoundChats, type Message } from '@app/shared'
import { Zip } from '../files/zip.ts'

/** A chat as it stands in a file. Everything in it is only words: nothing is opened, run or fetched because of it. */
export interface Brought { id: string; title: string; at: string; messages: { role: 'user' | 'assistant'; text: string; at: string }[] }
const MOST = { file: 600e6, chats: 20_000, messages: 5_000, letters: 400_000, attached: 50_000 }
export const FORM = `${BRAND.id}-chats`

type Loose = Record<string, unknown>
const obj = (x: unknown): Loose | null => (x && typeof x === 'object' && !Array.isArray(x) ? x as Loose : null), list = (x: unknown): unknown[] => (Array.isArray(x) ? x as unknown[] : []), str = (x: unknown): string => (typeof x === 'string' ? x : '')
/** Seconds since 1970, as ChatGPT writes them, or a date in words. Nothing lies in the future. */
function when(x: unknown, or: string): string { const t = typeof x === 'number' ? x * 1_000 : typeof x === 'string' ? Date.parse(x) : NaN; return Number.isFinite(t) && t > 0 && t <= Date.now() ? new Date(t).toISOString() : or }
/** Several words of the same side in a row become one message, as they do in this app. */
function joined(all: Brought['messages']): Brought['messages'] {
  const out: Brought['messages'] = []
  for (const m of all) { const text = m.text.trim(), last = out.at(-1); if (!text) continue; if (last?.role === m.role) last.text = `${last.text}\n\n${text}`.slice(0, MOST.letters); else if (out.length < MOST.messages) out.push({ ...m, text: text.slice(0, MOST.letters) }) }
  return out
}
const titled = (t: string, first: string): string => (t.replace(/\s+/g, ' ').trim() || first.replace(/\s+/g, ' ').trim()).slice(0, 120) || 'Chat'
const made = (id: string, title: string, at: string, messages: Brought['messages']): Brought | null => { const all = joined(messages); return id && all.length ? { id, title: titled(title, all[0]!.text), at, messages: all } : null }

/** A chat of ChatGPT is a tree, because a question can be asked anew. What counts is the way that was open last. */
function fromChatGpt(c: Loose, now: string): Brought | null {
  const nodes = obj(c['mapping']), begun = when(c['create_time'], now)
  if (!nodes) return null
  let at = str(c['current_node'])
  if (!obj(nodes[at])) at = Object.keys(nodes).findLast((k) => !list(obj(nodes[k])?.['children']).length) ?? ''
  const way: Brought['messages'] = [], seen = new Set<string>()
  for (let n = obj(nodes[at]); n && !seen.has(at); at = str(n['parent']), n = obj(nodes[at])) {
    seen.add(at)
    const m = obj(n['message']), role = str(obj(m?.['author'])?.['role']), content = obj(m?.['content']), type = str(content?.['content_type'])
    if (!m || (role !== 'user' && role !== 'assistant') || (type !== 'text' && type !== 'multimodal_text') || obj(m['metadata'])?.['is_visually_hidden_from_conversation'] === true || (str(m['recipient']) || 'all') !== 'all') continue
    // Signs of its own around the numbers of sources mean nothing outside of it.
    const text = list(content?.['parts']).map((p) => (typeof p === 'string' ? p : obj(p) ? str(obj(p)!['text']) || '[A picture or a recording was here.]' : '')).join('\n').replace(/\ue200[^\ue201]*\ue201/g, '').replace(/[\ue000-\uf8ff]/g, '')
    way.push({ role, text, at: when(m['create_time'], begun) })
  }
  return made(str(c['conversation_id']) || str(c['id']), str(c['title']), begun, way.reverse())
}
function fromClaude(c: Loose, now: string): Brought | null {
  const begun = when(c['created_at'], now)
  return made(str(c['uuid']), str(c['name']), begun, list(c['chat_messages']).flatMap((x) => {
    const m = obj(x), sender = str(m?.['sender'])
    if (!m || (sender !== 'human' && sender !== 'assistant')) return []
    const blocks = list(m['content']).flatMap((b) => { const o = obj(b); return o && str(o['type']) === 'text' ? [str(o['text'])] : [] }).join('\n\n'), files = list(m['attachments']).flatMap((a) => { const o = obj(a); return o ? [`File ${str(o['file_name']) || 'without a name'}:\n${str(o['extracted_content']).slice(0, MOST.attached)}`] : [] })
    return [{ role: sender === 'human' ? 'user' as const : 'assistant' as const, text: [blocks || str(m['text']), ...files].filter(Boolean).join('\n\n'), at: when(m['created_at'], begun) }]
  }))
}
function fromOwn(c: Loose, now: string): Brought | null {
  const begun = when(c['at'], now)
  return made(str(c['id']), str(c['title']), begun, list(c['messages']).flatMap((x) => { const m = obj(x), role = str(m?.['role']); return m && (role === 'user' || role === 'assistant') ? [{ role, text: str(m['text']), at: when(m['at'], begun) }] : [] }))
}

/** Knows by itself what kind of file it is. */
export function readChats(data: Buffer, now = new Date().toISOString()): { from: ChatsFrom; chats: Brought[]; left: number } {
  const texts: string[] = []
  if (data.subarray(0, 4).toString('hex') === '504b0304') {
    const zip = new Zip(data, true), names = zip.names().filter((n) => /(^|\/)conversations(-\d+)?\.json$/i.test(n)).sort()
    if (!names.length) throw new Error('There are no chats in this file. Choose the export of ChatGPT or Claude as it came, a .zip file.')
    for (const n of names) texts.push(zip.text(n) ?? '')
  } else texts.push(data.toString('utf8').replace(/^\ufeff/, ''))
  const all: unknown[] = []
  let own = false
  for (const t of texts) {
    let x: unknown
    try { x = JSON.parse(t) } catch { throw new Error('This file can’t be read. Choose the export of ChatGPT or Claude as it came, or a file with chats of this app.') }
    if (obj(x)?.['form'] === FORM) { own = true; all.push(...list(obj(x)!['chats'])) } else all.push(...(Array.isArray(x) ? x as unknown[] : list(obj(x)?.['conversations'])))
  }
  const from: ChatsFrom | null = own ? 'own' : all.some((c) => obj(obj(c)?.['mapping'])) ? 'chatgpt' : all.some((c) => Array.isArray(obj(c)?.['chat_messages'])) ? 'claude' : null
  if (!from) throw new Error('There are no chats of ChatGPT, Claude or this app in this file.')
  const read = { own: fromOwn, chatgpt: fromChatGpt, claude: fromClaude }[from], chats = new Map<string, Brought>()
  for (const x of all.slice(0, MOST.chats)) { const c = obj(x), one = c && read(c, now); if (one) chats.set(one.id, one) }
  return { from, chats: [...chats.values()].sort((a, b) => b.at.localeCompare(a.at)), left: all.length - chats.size }
}
/** Reads it from the disk, with a limit. */
export function openChats(path: string): ReturnType<typeof readChats> {
  if (statSync(path).size > MOST.file) throw new Error('This file is too large.')
  return readChats(readFileSync(path))
}

/** What was read waits here until the user has chosen. */
export class Waiting {
  #all = new Map<string, { from: ChatsFrom; chats: Brought[] }>()
  hold(r: ReturnType<typeof readChats>, there: (from: ChatsFrom, id: string) => boolean): FoundChats {
    // The one before was not taken. It is large, so only one waits at a time.
    this.#all.clear()
    const token = randomUUID()
    this.#all.set(token, r)
    return { token, from: r.from, left: r.left, chats: r.chats.map((c) => ({ id: c.id, title: c.title, at: c.at, messages: c.messages.length, ...(there(r.from, c.id) ? { there: true as const } : {}) })) }
  }
  take(token: string): { from: ChatsFrom; chats: Brought[] } { const r = this.#all.get(token); if (!r) throw new Error('This file has to be read again.'); this.#all.delete(token); return r }
}

/** A chat of another program as events of this one, each with its old time. */
export function eventsOf(c: Brought, from: ChatsFrom, set: { modelId: string | null } & Omit<Extract<EventBody, { type: 'session.settings' }>, 'type'>): [sessionId: string, body: EventBody, at: string][] {
  const id = randomUUID(), { modelId, ...rest } = set, out: [string, EventBody, string][] = [[id, { type: 'session.created', title: c.title, kind: 'chat', folder: null, modelId, brought: { from, id: c.id } }, c.at], [id, { type: 'session.settings', ...rest }, c.at]]
  let last = c.at
  for (const m of c.messages) {
    const messageId = randomUUID(), at = m.at > last ? m.at : last
    last = at
    if (m.role === 'user') out.push([id, { type: 'message.user', messageId, text: m.text, from: 'window' }, at])
    else out.push([id, { type: 'answer.started', messageId, modelId: `brought:${from}`, effort: 'off' }, at], [id, { type: 'answer.done', messageId, text: m.text, thinking: '', brought: true, stats: { readTokens: 0, cachedTokens: 0, writtenTokens: 0, readPerSecond: 0, writePerSecond: 0, seconds: 0 } }, at])
  }
  return out
}

/** All that was said, without thoughts, tools and their output. What the user wrote during an answer stands where it came in. */
export const saidIn = (all: Message[]): Brought['messages'] => all.flatMap((m) => {
  const out: Brought['messages'] = [], files = (m.files ?? []).map((f) => `[File: ${f.name}]`).join('\n'), parts = [...(m.steps ?? []).map((s) => s.text), m.text]
  let own: string[] = []
  const put = (more = ''): void => { const text = [...own, more].filter((t) => t.trim()).join('\n\n'); own = []; if (text) out.push({ role: m.role, text, at: m.at }) }
  for (const [i, text] of parts.entries()) { for (const a of m.added ?? []) if (a.step === i) { put(); out.push({ role: 'user', text: a.text, at: m.at }) } own.push(text) }
  put(files)
  return out
})
export const asFile = (chats: Brought[]): string => JSON.stringify({ form: FORM, version: 1, chats }, null, 1)
export const asText = (chats: Brought[]): string => chats.map((c) => `# ${c.title}\n\n${new Date(c.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}\n\n${c.messages.map((m) => `**${m.role === 'user' ? 'You' : 'AI'}**\n\n${m.text}`).join('\n\n')}\n`).join('\n---\n\n')
