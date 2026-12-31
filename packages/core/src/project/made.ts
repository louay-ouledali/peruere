import { createHash } from 'node:crypto'
import { undoneIn } from '@app/shared'
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import type { AppEvent, Made, MadeKind, MadeVersion, MadeView } from '@app/shared'
import { decode } from '../agent/files.ts'
import type { Place } from '../agent/place.ts'
import { textOf } from '../files/kinds.ts'
import type { Undo } from '../parts.ts'
import { hasScript, marked } from './marked.ts'

const LARGEST = 2_000_000, MOST = 60, MOST_BESIDE = 40
/** Where the words of one version are. */
type Where = { text: string } | { file: string } | { state: string; path: string } | { disk: string }
interface One extends Omit<Made, 'versions'> { versions: (MadeVersion & { where: Where })[] }
interface MadeOptions {
  events: (sessionId: string) => AppEvent[]
  place: (sessionId: string) => Place | null
  data: (fileId: string) => Buffer
  undo: () => Undo | null
}
const kindOf = (name: string): MadeKind | null => (/\.(html?|xhtml)$/i.test(name) ? 'page' : /\.svg$/i.test(name) ? 'drawing' : /\.(md|markdown)$/i.test(name) ? 'text' : null)
const idOf = (from: Made['from'], name: string): string => createHash('sha256').update(`${from}\n${name}`).digest('hex').slice(0, 16)

/** Pages and drawings that stand whole in an answer. A few lines to explain something are none. */
export function blocksIn(text: string): { kind: 'page' | 'drawing'; text: string; name: string }[] {
  return [...text.matchAll(/^( {0,3})(`{3,}|~{3,})[ \t]*([\w-]*)[^\n]*\n([^]*?)\n {0,3}\2[`~]*[ \t]*$/gm)].flatMap((m) => {
    const word = m[3]!.toLowerCase(), body = m[4]!, drawing = (word === 'svg' || word === 'xml' || word === 'html') && /^\s*(?:<\?xml[^>]*>\s*)?(?:<!doctype svg[^>]*>\s*)?<svg\b[^]*<\/svg>\s*$/i.test(body)
    if (!drawing && !(word === 'html' && (/<!doctype html|<html\b|<body\b/i.test(body) || body.length > 600))) return []
    const title = /<title[^>]*>([^<]{1,80})<\/title>/i.exec(body)?.[1]?.replace(/\s+/g, ' ').trim() || /<h1[^>]*>([^<]{1,80})<\/h1>/i.exec(body)?.[1]?.replace(/\s+/g, ' ').trim()
    return [{ kind: drawing ? 'drawing' as const : 'page' as const, text: body, name: title ?? '' }]
  })
}
/** How much of the lines of the smaller one stands in the other. */
function alike(a: string, b: string): number {
  const lines = (t: string): Set<string> => new Set(t.split('\n').map((l) => l.trim()).filter((l) => l.length > 3)), [x, y] = [lines(a), lines(b)].sort((p, q) => p.size - q.size) as [Set<string>, Set<string>]
  return x.size ? [...x].filter((l) => y.has(l)).length / x.size : 0
}

export class MadeThings {
  #o: MadeOptions
  constructor(o: MadeOptions) { this.#o = o }

  #all(sessionId: string): One[] {
    const events = this.#o.events(sessionId), undone = undoneIn(events), all = new Map<string, One>(), calls = new Map<string, { messageId: string; path: string }>()
    const add = (from: Made['from'], name: string, kind: MadeKind, v: MadeVersion & { where: Where }, key = name): void => { const id = idOf(from, key), one = all.get(id); if (one) { one.versions.push(v); one.name = name } else all.set(id, { id, name, kind, from, versions: [v] }) }
    let blocks = 0
    const written: { key: string; name: string; text: string; kind: MadeKind }[] = [], place = this.#o.place(sessionId)
    for (const e of events) {
      if (e.type === 'answer.step') for (const c of e.calls) { if ((c.tool === 'write_file' || c.tool === 'edit_file') && place) { const p = pathIn(c.input); if (p && kindOf(p)) calls.set(c.callId, { messageId: e.messageId, path: p }) } }
      else if (e.type === 'tool.saved' && e.after && e.after !== e.before && calls.has(e.callId) && !undone.has(calls.get(e.callId)!.messageId)) {
        const c = calls.get(e.callId)!, s = safe(place!, c.path)
        if (s) add('folder', s.shown, kindOf(s.shown) ?? 'text', { at: e.at, messageId: c.messageId, where: { state: e.after, path: s.shown } })
      } else if (e.type === 'tool.done' && e.ok) for (const f of e.files ?? []) { const kind = kindOf(f.name); if (kind && f.bytes <= LARGEST) add('card', f.name, kind, { at: e.at, messageId: messageOf(events, e.callId), where: { file: f.id } }) }
      if (e.type === 'answer.done' || e.type === 'answer.step') for (const b of blocksIn(e.text)) {
        // The same thing again: by its title, or because most of its lines are the same.
        const old = written.findLast((w) => w.kind === b.kind && ((b.name && w.name === b.name) || alike(w.text, b.text) >= 0.4)), key = old?.key ?? `${++blocks}`, name = b.name || old?.name || (b.kind === 'page' ? 'Page' : 'Drawing')
        written.push({ key, name, text: b.text, kind: b.kind })
        add('answer', name, b.kind, { at: e.at, messageId: e.messageId, where: { text: b.text } }, key)
      }
    }
    // Two in a row from one answer are one version: nobody saw the first.
    for (const one of all.values()) {
      if (one.from !== 'folder') continue
      one.versions = one.versions.filter((v, i) => one.versions[i + 1]?.messageId !== v.messageId)
      const s = place && safe(place, one.name), last = one.versions.at(-1)!
      if (s) try { if (statSync(s.full).size <= LARGEST) last.where = { disk: s.shown } } catch { /* deleted since */ }
    }
    return [...all.values()].sort((a, b) => (a.versions.at(-1)!.at < b.versions.at(-1)!.at ? 1 : -1)).slice(0, MOST)
  }
  list(sessionId: string): Made[] { return this.#all(sessionId).map(({ versions, ...one }) => ({ ...one, versions: versions.map(({ at, messageId }) => ({ at, messageId })) })) }

  async #text(sessionId: string, w: Where): Promise<string> {
    if ('text' in w) return w.text
    let data: Buffer | null | undefined
    if ('file' in w) data = this.#o.data(w.file)
    else if ('state' in w) data = await this.#o.undo()?.read?.(w.state, w.path)
    else { const s = safe(this.#o.place(sessionId)!, w.disk); data = s ? readFileSync(s.full) : null }
    const text = data && data.length <= LARGEST ? 'file' in w ? textOf(data) : decode(data)?.text : null
    if (text === null || text === undefined) throw new Error('This version can\'t be shown any more.')
    return text
  }
  async get(sessionId: string, id: string, version: number, scripts = false): Promise<MadeView> {
    const one = this.#all(sessionId).find((m) => m.id === id), v = one?.versions[version]
    if (!one || !v) throw new Error('This is no longer there.')
    const text = await this.#text(sessionId, v.where), place = one.from === 'folder' ? this.#o.place(sessionId) : null
    if (one.kind === 'text') return { kind: 'text', text }
    const whole = place && one.kind === 'page' ? (t: string): string => withBeside(t, place, path.posix.dirname(one.name), scripts) : (t: string): string => t
    return { kind: one.kind, text, shown: whole(scripts ? text : marked(text)), ...(hasScript(text) ? { runs: true as const } : {}) }
  }
}
const messageOf = (events: AppEvent[], callId: string): string => { const e = events.find((x) => x.type === 'answer.step' && x.calls.some((c) => c.callId === callId)); return e?.type === 'answer.step' ? e.messageId : '' }
function pathIn(input: string): string | null { try { const p = (JSON.parse(input) as { path?: unknown }).path; return typeof p === 'string' && p ? p : null } catch { return null } }
function safe(place: Place, name: string): { full: string; shown: string } | null { try { const s = place.look(name); return s.inside && !s.secret && !s.git && !s.app ? s : null } catch { return null } }

const PICTURE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml' }
/** Puts the styles and pictures that lie beside the page into it, because in its frame it can load nothing. Only from the folder of the chat, and never a file that may hold a key. */
function withBeside(html: string, place: Place, folder: string, scripts: boolean): string {
  let left = MOST_BESIDE, room = 8_000_000
  const read = (src: string): { data: Buffer; ending: string } | null => {
    const name = src.replace(/[?#].*$/, '')
    if (!name || /^([a-z][a-z\d+.-]*:|\/\/)/i.test(name) || left <= 0) return null
    left--
    try {
      const s = safe(place, decodeURIComponent(name.startsWith('/') ? name.slice(1) : path.posix.join(folder, name))), is = s && statSync(s.full)
      if (!s || !is || !is.isFile() || is.size > Math.min(LARGEST, room)) return null
      room -= is.size
      return { data: readFileSync(s.full), ending: path.extname(s.full).slice(1).toLowerCase() }
    } catch { return null }
  }
  const attr = (tag: string, name: string): string | undefined => { const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m?.[1] ?? m?.[2] ?? m?.[3] }
  let out = html.replace(/<link\b[^>]*>/gi, (tag) => { if (!/\bstylesheet\b/i.test(attr(tag, 'rel') ?? '')) return tag; const f = read(attr(tag, 'href') ?? ''); return f?.ending === 'css' ? `<style>${f.data.toString('utf8').replace(/<\/style/gi, '<\\/style')}</style>` : tag })
  out = out.replace(/(<img\b[^>]*?\ssrc\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi, (all, before: string, a?: string, b?: string) => { const f = read(a ?? b ?? ''), type = f && PICTURE[f.ending]; return type ? `${before}"data:${type};base64,${f.data.toString('base64')}"` : all })
  return scripts ? out.replace(/<script\b([^>]*)>\s*<\/script>/gi, (all, rest: string) => { const f = read(attr(` ${rest}`, 'src') ?? ''); return f && /^m?js$/.test(f.ending) ? `<script${/\btype\s*=\s*["']?module/i.test(rest) || /\sdefer\b/i.test(rest) ? ' type="module"' : ''}>${f.data.toString('utf8').replace(/<\/script/gi, '<\\/script')}</script>` : all }) : out
}
