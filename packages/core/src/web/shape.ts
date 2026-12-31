import { plain } from './entities.ts'
import { day } from './facts.ts'
import type { Rules } from './gate.ts'
import { Refused } from './net.ts'
import { isCommon } from './passages.ts'
import type { Asking, Hit } from './services.ts'

// Small things every service needs: reading an answer that may hold anything, and asking the way each of them wants it.

export type Thing = Record<string, unknown>
export const text = (v: unknown, most = 300): string | undefined => { if (typeof v !== 'string') return undefined; const s = plain(v.replace(/<[^<>]*>/g, '')).replace(/\s+/g, ' ').trim(); return s ? s.slice(0, most) : undefined }
export const list = (v: unknown): Thing[] => (Array.isArray(v) ? v.filter((x): x is Thing => !!x && typeof x === 'object') : [])
export const at = (v: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Thing)[k] : undefined), v)
export const web = (v: unknown): string | undefined => (typeof v === 'string' && /^https?:\/\//.test(v) && v.length < 4_000 ? v : undefined)
export const num = (v: unknown): number | undefined => (typeof v === 'number' && v > 0 ? v : undefined)
export function json(raw: string): unknown { try { return JSON.parse(raw) } catch { throw new Refused('This service gave an answer that can\'t be read.') } }
export const known = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
export function hit(title: unknown, address: unknown, passages: unknown[], more: { date?: unknown; picture?: unknown } = {}): Hit[] {
  const a = web(address)
  return a ? [known({ title: text(title) ?? a, address: a, passages: passages.map((p) => text(p, 1_500)).filter((p): p is string => !!p), date: day(text(more.date)), picture: web(more.picture) })] : []
}

/** One call of a tool over MCP. Both services here answer without a session before it. */
export async function tool(a: Asking, name: string, input: Thing, headers: Record<string, string> = {}): Promise<string> {
  const raw = await a.gate.ask(a.address, { signal: a.signal, headers: { accept: 'application/json, text/event-stream', ...headers }, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } } })
  const line = raw.trimStart().startsWith('{') ? raw : raw.split('\n').findLast((l) => l.startsWith('data:'))?.slice(5) ?? ''
  const result = at(json(line), 'result'), words = list(at(result, 'content')).map((c) => c['text']).filter((t) => typeof t === 'string').join('\n')
  // A refusal comes with status 200 here.
  if (!result || at(result, 'isError')) { a.gate.rest(/rate|limit|quota/i.test(words) ? 'it was asked too quickly or too often' : 'it answered with an error'); throw new Refused('This service said no for now.') }
  return words
}

export const wiki = (a: Asking, more: Record<string, string>): Promise<string> => a.gate.ask(`${a.address}?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', maxlag: '5', ...more })}`, { signal: a.signal })
/** Wikimedia reports trouble inside a good answer. */
export function pages(a: Asking, raw: string): Thing[] {
  const j = json(raw)
  if (at(j, 'error')) { const code = text(at(j, 'error', 'code'), 40) ?? 'an error'; a.gate.rest(/busy|maxlag|ratelimited/.test(code) ? 'it has too much to do' : `it answered ${code}`); throw new Refused('This service is too busy.') }
  return list(at(j, 'query', 'pages')).sort((x, y) => Number(x['index'] ?? 0) - Number(y['index'] ?? 0))
}
/** Words that are a title too, but say nothing alone. */
export const FILLER = /^(?:news|latest|new|best|top|good|cheap|budget|recipes?|recette|ricetta|receta|rezept|side|effects?|price|prices|cost|how|tall|high|big|old|versions?|today|week|year|review|reviews|list|facts?|actualités?|taux|prix|meilleure?s?|おすすめ|newest|recent|current(?:ly)?|updates?|updated|releases?|released|dates?|models?|january|february|march|april|may|june|july|august|september|october|november|december|20[2-9]\d)$/iu
/** What a question is about: its words without those that say nothing alone. */
export function matter(question: string): string[] {
  const words = [...new Set((question.match(/[\p{L}\p{M}\p{N}.+#'’-]+/gu) ?? []).map((w) => w.replace(/^[.'’-]+|[.'’-]+$/g, '')).filter((w) => w && !isCommon(w)))].slice(0, 20), rest = words.filter((w) => !FILLER.test(w))
  return rest.length ? rest : words
}
// Whoever names no contact gets 10 requests a minute from them, for Wikipedia and Commons together (read on 26 December 2026). With a contact in the name it would be 200.
export const WIKIMEDIA: Rules = { gap: 100, atOnce: 1, perMinute: 9, group: 'wikimedia', ms: 4_000 }
/** Written like a name. The first word of a question always has a capital, so that one says nothing. */
export const isName = (w: string, question: string): boolean => (/^\p{Lu}/u.test(w) || /\p{L}\d|\d\p{L}/u.test(w)) && !question.trimStart().startsWith(w)
/** Whether a question is about programming. */
export const ABOUT_CODE = /\b(?:javascript|typescript|python|java|kotlin|swift|rust|golang|php|ruby|html|css|sql|sqlite|postgres\w*|react|vue|angular|node(?:\.?js)?|npm|git|docker|linux|bash|powershell|regex|api|json|exception|stack ?trace|compiler?|segfault|undefined|null pointer|webpack|vite|django|flask|laravel|spring boot|c\+\+|c#|\.net)(?![\w+#])/i
