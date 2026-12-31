import { readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { FOLLOW_LIMITS, type ChatFile, type FollowApi, type FollowSource, type Message } from '@app/shared'
import { NO_WORDS } from '../files/kinds.ts'
import { headOf } from '../notes/notes.ts'
import { placesOfParts, placesOfText } from './compare.ts'
import type { NewSource, Read } from './follow.ts'

/** What the sources of a followed thing are read from. */
export interface SourceAccess {
  session(id: string): { title: string; updatedAt: string; away: boolean } | null
  messages(id: string): Message[]
  file(id: string): { file: ChatFile; data: Buffer }
  note(id: string): { text: string; changed: string } | null
  /** One mail of a connected service. */
  mail(service: string, item: string, signal: AbortSignal): Promise<{ title: string; by?: string; date?: string; text: string }>
  page(address: string): Promise<{ title: string; text: string }>
  /** A document in the parts it is read into. */
  parts(name: string, data: Buffer): Promise<{ label: string; text: string }[]>
  /** The folder of the app. Nothing in it is ever a source. */
  appFolder: string
}
const MOST_BYTES = 20 * 2 ** 20
const HELLO = /^(hi|hello|hey|dear|good (morning|day|afternoon|evening)|hallo|liebe[rs]?|sehr geehrte[rs]?|guten (tag|morgen|abend)|bonjour|salut|ch[eè]re?)\b[^,!.:\n]{0,40}([,!.:]|$)\s*/i
/** What a mail or a task is about in one line: its subject, or its first words after the greeting. */
export function headline(text: string): string {
  const subject = /^[ \t]*(?:subject|betreff|objet):[ \t]*(\S.*)$/im.exec(text)?.[1]
  const line = subject ?? text.split(/\n|(?<=[.!?])\s+/).map((l) => l.trim().replace(HELLO, '')).find((l) => l.length > 3) ?? text.trim().split('\n')[0]!
  const short = line.trim().replace(/[\s.,:;!]+$/, '').slice(0, FOLLOW_LIMITS.title)
  return short.charAt(0).toUpperCase() + short.slice(1)
}
/** What the program for documents reads. */
export const DOCUMENT = /\.(pdf|docx?|pptx?|xlsx?|odt|odp|ods|rtf|epub|ipynb)$/i

function onDisk(a: SourceAccess, ref: string): string {
  if (!path.isAbsolute(ref) || /^[\\/]{2}/.test(ref)) throw new Error('Choose a file on this computer.')
  let full: string
  try { full = realpathSync.native(ref) } catch { throw new Error('This file was not found.') }
  let app = path.resolve(a.appFolder)
  try { app = realpathSync.native(app) } catch { /* not made yet */ }
  const inside = path.relative(app, full)
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) throw new Error('This file belongs to the app itself.')
  const is = statSync(full)
  if (!is.isFile()) throw new Error('This is not a file.')
  if (is.size > MOST_BYTES) throw new Error('This file is too large.')
  return full
}
const chatText = (a: SourceAccess, id: string): string => a.messages(id).filter((m) => m.text.trim()).map((m) => `${m.role === 'user' ? 'User' : 'AI'}: ${m.text}`).join('\n\n')

async function documentOf(a: SourceAccess, name: string, data: Buffer): Promise<Read> {
  // Plain text keeps its line numbers. Everything else is read by the program for documents.
  if (!DOCUMENT.test(name) && !data.subarray(0, 8_000).includes(0)) { const text = data.toString('utf8'); return { text, places: placesOfText(text) } }
  // A page that is only a picture says so in words of the app. They aren't what stands in the file.
  const read = await a.parts(name, data), blind = read.reduce((n, p) => n + p.text.split(NO_WORDS).length - 1, 0), parts = read.map((p) => ({ ...p, text: p.text.replaceAll(NO_WORDS, '') })), places = placesOfParts(parts)
  if (!places.length) throw new Error(blind ? 'There are only pictures in it, no words to read.' : 'There are no words in it to read.')
  return { text: parts.map((p) => p.text).join('\n\n'), places, ...(blind ? { blind } : {}) }
}

export async function readSource(a: SourceAccess, s: FollowSource, kept: string | undefined, signal: AbortSignal): Promise<Read> {
  signal.throwIfAborted()
  const plain = (text: string): Read => ({ text, places: placesOfText(text) })
  if (kept !== undefined) return plain(kept)
  if (s.kind === 'chat') { if (!a.session(s.ref)) throw new Error('This chat is gone.'); return plain(chatText(a, s.ref)) }
  if (s.kind === 'note') { const n = a.note(s.ref); if (!n) throw new Error('This note is gone.'); return plain(n.text) }
  if (s.kind === 'page') return plain((await a.page(s.ref)).text)
  if (s.kind !== 'file') throw new Error('Its words were not kept.')
  if (s.ref.startsWith('chat:')) { const f = a.file(s.ref.slice(5)); return documentOf(a, f.file.name, f.data) }
  const full = onDisk(a, s.ref)
  return documentOf(a, path.basename(full), readFileSync(full))
}

/** Changes when the source does, without reading it. */
export function markOf(a: SourceAccess, s: FollowSource): string | null {
  try {
    if (s.kind === 'chat') return a.session(s.ref)?.updatedAt ?? null
    if (s.kind === 'note') return a.note(s.ref)?.changed ?? null
    if (s.kind !== 'file') return null
    // A document of a chat never changes. A new one takes its place.
    if (s.ref.startsWith('chat:')) return s.ref
    const is = statSync(s.ref)
    return `${is.mtimeMs}:${is.size}`
  } catch { return null }
}

/** What somebody hands in, with what the app finds out about it. */
export async function newSource(a: SourceAccess, i: FollowApi['follow.source.add']['in'], signal: AbortSignal): Promise<NewSource> {
  const ref = i.ref.trim(), firstLine = (t: string): string => t.trim().split('\n')[0]!.slice(0, FOLLOW_LIMITS.title), title = i.title?.trim()
  if (i.kind === 'words' || i.kind === 'event') {
    const text = (i.text ?? i.title ?? '').trim()
    if (!text) throw new Error('Write what it says.')
    return { kind: i.kind, ref: ref || firstLine(text), title: title || headline(text), role: i.role ?? 'asks', text }
  }
  if (!ref) throw new Error('Choose what belongs to it.')
  if (i.kind === 'mail') {
    const cut = ref.indexOf(':')
    if (cut < 1) throw new Error('This mail was not found.')
    const m = await a.mail(ref.slice(0, cut), ref.slice(cut + 1), signal)
    return { kind: 'mail', ref, title: title || m.title, role: i.role ?? 'asks', text: m.text, ...(m.by ? { by: m.by.slice(0, 200) } : {}), ...(m.date ? { at: m.date } : {}) }
  }
  if (i.kind === 'chat') {
    const s = a.session(ref)
    if (!s) throw new Error('This chat is gone.')
    return { kind: 'chat', ref, title: title || s.title, role: i.role ?? 'about', ...(s.away ? {} : { here: true as const }) }
  }
  if (i.kind === 'note') {
    const n = a.note(ref)
    if (!n) throw new Error('This note is gone.')
    return { kind: 'note', ref, title: title || headOf(n.text).title || 'A note', role: i.role ?? 'work' }
  }
  if (i.kind === 'page') { const p = await a.page(ref); return { kind: 'page', ref, title: title || p.title || ref, role: i.role ?? 'asks' } }
  const name = ref.startsWith('chat:') ? a.file(ref.slice(5)).file.name : path.basename(onDisk(a, ref))
  return { kind: 'file', ref, title: title || name, role: i.role ?? 'work' }
}
