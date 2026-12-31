import type { AppEvent, Session } from '@app/shared'
import { SAID, type EventLog } from './log.ts'

const MOST = 40, PIECE = 90, BEFORE = 30
/** The words of all sessions stay in memory this long after a search. */
const KEEP_MS = 3 * 60_000

interface Said { seq: number; messageId: string; words: string }

/** The same for "Café", "cafe" and "CAFÉ". */
export function fold(text: string): string {
  // Most texts have no accents, and this is much quicker for them.
  if (/^[\x00-\x7f]*$/.test(text)) return text.toLowerCase()
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\u0300-\u036f]/g, '').replaceAll('ς', 'σ')
}

/**
 * Finds sessions by their title and their words. Reading the words from the disk takes 100 to 200 ms with 80 MB of log, and the service
 * stands still meanwhile. In memory a search takes a few. So they are read with the first search, follow the log, and go when nobody searches any more.
 */
export class Search {
  #log: EventLog
  #said: Map<string, Said[]> | null = null
  #later: NodeJS.Timeout | null = null
  #keepMs: number

  constructor(log: EventLog, keepMs = KEEP_MS) {
    this.#log = log
    this.#keepMs = keepMs
    log.onAppend((e) => this.#follow(e))
  }
  /** Holds the words in memory right now. */
  get awake(): boolean { return this.#said !== null }

  /** Every word has to be in the title or in one and the same message. `sessions` come in the order the answer has. `whole`: not as a part of another word. */
  find(text: string, sessions: Session[], whole = false): { id: string; piece: string; messageId?: string }[] {
    const wanted = [...new Set(fold(text).split(/\s+/).filter(Boolean))]
    if (!wanted.length) return []
    const alone = new Map(whole ? wanted.map((w) => [w, new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[^\p{L}\p{N}]/gu, '\\$&')}(?![\\p{L}\\p{N}])`, 'u')]) : []), holds = (words: string, w: string): boolean => alone.get(w)?.test(words) ?? words.includes(w)
    const said = this.#wake(), out: { id: string; piece: string; messageId?: string }[] = []
    for (const s of sessions) {
      const title = fold(s.title), rest = wanted.filter((w) => !holds(title, w))
      const hit = rest.length ? said.get(s.id)?.find((m) => rest.every((w) => holds(m.words, w))) : undefined
      if (rest.length && !hit) continue
      const messageId = hit && this.#log.messageOf(hit.seq)
      out.push({ id: s.id, piece: hit ? around(this.#log.textOf(hit.seq), rest.map((w) => alone.get(w)?.exec(hit.words)?.index ?? w)) : '', ...(messageId ? { messageId } : {}) })
      if (out.length === MOST) break
    }
    return out
  }
  close(): void { if (this.#later) clearTimeout(this.#later); this.#later = null; this.#said = null }

  #wake(): Map<string, Said[]> {
    if (this.#later) clearTimeout(this.#later)
    this.#later = setTimeout(() => this.close(), this.#keepMs).unref()
    if (this.#said) return this.#said
    const said = this.#said = new Map<string, Said[]>()
    /** Where each message of the user begins, and what the last step back left, for each session. */
    const begins = new Map<string, number>(), gone = new Map<string, Said[]>()
    for (const { seq, type, sessionId, messageId, text, instead } of this.#log.words()) {
      if (type === 'session.rewound') {
        const from = begins.get(messageId) ?? Infinity, all = said.get(sessionId) ?? []
        gone.set(sessionId, [...all.filter((m) => m.seq >= from), ...(gone.get(sessionId) ?? [])])
        said.set(sessionId, all.filter((m) => m.seq < from))
        continue
      }
      if (type === 'session.returned') { said.set(sessionId, [...(said.get(sessionId) ?? []), ...(gone.get(sessionId) ?? [])]); gone.delete(sessionId); continue }
      if (type === 'message.user' || type === 'answer.started') gone.delete(sessionId)
      if (type === 'message.user') begins.set(messageId, seq)
      if (instead) this.#drop(sessionId, instead)
      this.#add(sessionId, seq, messageId, text)
    }
    return said
  }
  #add(sessionId: string, seq: number, messageId: string, text: string): void {
    if (!text.trim()) return
    const list = this.#said!.get(sessionId), one = { seq, messageId, words: fold(text) }
    if (list) list.push(one)
    else this.#said!.set(sessionId, [one])
  }
  #drop(sessionId: string, messageId: string): void {
    const list = this.#said!.get(sessionId)
    if (list) this.#said!.set(sessionId, list.filter((m) => m.messageId !== messageId))
  }
  #follow(e: AppEvent): void {
    if (!this.#said) return
    if (e.type === 'session.deleted') this.#said.delete(e.sessionId)
    // Rare, and easier to read anew than to follow. The next search does.
    else if (e.type === 'session.rewound' || e.type === 'session.returned' || e.type === 'session.forked' || e.type === 'answer.picked') this.close()
    else if (e.type === 'answer.started' && e.instead) this.#drop(e.sessionId, e.instead)
    else if (SAID.includes(e.type) && 'messageId' in e && 'text' in e) this.#add(e.sessionId, e.seq, e.messageId, e.text)
  }
}

/** The place of the first of these words, in the text as it was written. A number is a place that was found already. */
export function around(text: string, words: (string | number)[]): string {
  const folded = fold(text)
  const at = Math.min(...words.map((w) => (typeof w === 'number' ? w : folded.indexOf(w))).filter((i) => i >= 0))
  if (!Number.isFinite(at)) return ''
  // Without its accents a text can be shorter, so the place is counted again letter by letter.
  let start = 0
  if (folded.length === text.length) start = at
  else for (let n = 0; start < text.length; start += String.fromCodePoint(text.codePointAt(start)!).length) { n += fold(String.fromCodePoint(text.codePointAt(start)!)).length; if (n > at) break }
  let from = Math.max(0, start - BEFORE), to = Math.min(text.length, from + PIECE)
  from = Math.max(0, Math.min(from, to - PIECE))
  // Whole words at both ends, unless a word is longer than that.
  if (from > 0) { const gap = text.slice(from, start).search(/\s/); if (gap >= 0) from += gap + 1; else if (/[\udc00-\udfff]/.test(text[from]!)) from++ }
  if (to < text.length) { const cut = text.slice(start, to).search(/\s\S*$/); if (cut > 0) to = start + cut; else if (/[\ud800-\udbff]/.test(text[to - 1]!)) to-- }
  const plain = text.slice(from, to).replace(/[*`]+|^#+\s/gm, '').replace(/\s+/g, ' ').trim()
  return `${from > 0 ? '…' : ''}${plain}${to < text.length ? '…' : ''}`
}
