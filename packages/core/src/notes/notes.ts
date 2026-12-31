import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { NOTE_LIMITS, type NoteLine, type NotePast, type UserNote } from '@app/shared'
import type { Answer, Turn } from '../engine/engine.ts'
import { around, fold } from '../sessions/search.ts'
import { message } from '../util/text.ts'
import { orderFor, withAnswer } from './help.ts'
import { applied, linesOf, shown, spans, type Span } from './pieces.ts'

/** What was asked for, the text it was made from, and the text it would become. */
interface Offer { ask: string; name: string; at: string; base: string; text: string }
interface Row { id: string; text: string; at: string; changed: string; pinned: number; session: string | null; offer: string | null }
interface Head { id: string; text: string; at: string; changed: string; pinned: number; offered: number; letters: number }
interface Old { n: number; note: string; at: string; why: NotePast['why']; text: string }
interface NotesOptions {
  db: DatabaseSync
  onChange: (all: NoteLine[]) => void
  onHelp: (news: { id: string; letters?: number; why?: string }) => void
  /** The name of a chat, or null when it is gone. */
  title: (sessionId: string) => string | null
  /** Only one at a time can work on this computer. */
  here: (modelId: string) => boolean
  ask: (modelId: string, turns: Turn[], letters: number, signal: AbortSignal, onText: (d: { text?: string; again?: true }) => void) => Promise<Answer>
  now?: () => number
}
/** While somebody writes, the state before is kept this often. */
const EVERY_MS = 10 * 60_000
/** So long a deleted one can come back. */
const REGRET_MS = 10 * 60_000
const PAST_LETTERS = 2_000_000
export const markOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 32)
const GONE = 'This note is no longer there.', CHANGED = 'This note was changed somewhere else meanwhile. Look at it again.', NO_OFFER = 'This offer is no longer there.'
/** Without the marks of Markdown at its beginning. */
const bare = (line: string): string => line.replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)*/, '').replace(/[*_`~]{1,3}(?=\S)|(?<=\S)[*_`~]{1,3}/g, '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()
/** Its first line with words, and how it goes on. */
export function headOf(text: string): { title: string; start: string } {
  const lines = text.split('\n').map(bare).filter(Boolean)
  return { title: (lines[0] ?? '').slice(0, 120), start: lines.slice(1).join(' ').slice(0, 160) }
}

export class Notes {
  #o: NotesOptions
  #open = new Map<string, { abort: AbortController; here: boolean }>()
  /** Deleted a moment ago. Never on the disk. */
  #just = new Map<string, { row: Row; past: Old[]; clock: NodeJS.Timeout }>()
  constructor(o: NotesOptions) {
    this.#o = o
    o.db.exec(`CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, text TEXT NOT NULL, at TEXT NOT NULL, changed TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, session TEXT, offer TEXT) STRICT;
      CREATE TABLE IF NOT EXISTS note_past (n INTEGER PRIMARY KEY AUTOINCREMENT, note TEXT NOT NULL, at TEXT NOT NULL, why TEXT NOT NULL, text TEXT NOT NULL) STRICT;
      CREATE INDEX IF NOT EXISTS note_past_of ON note_past (note, n)`)
  }
  #now(): string { return new Date((this.#o.now ?? Date.now)()).toISOString() }
  #row(id: string): Row { const r = this.#o.db.prepare('SELECT * FROM notes WHERE id = ?').get(id) as unknown as Row | undefined; if (!r) throw new Error(GONE); return r }
  #line = (r: Head): NoteLine => ({ id: r.id, ...headOf(r.text), at: r.at, changed: r.changed, letters: r.letters, ...(r.pinned ? { pinned: true as const } : {}), ...(r.offered ? { offer: true as const } : {}) })
  /** Only the beginning of each text is read for it. */
  list(): NoteLine[] { return (this.#o.db.prepare('SELECT id, substr(text, 1, 2000) AS text, at, changed, pinned, offer IS NOT NULL AS offered, length(text) AS letters FROM notes ORDER BY pinned DESC, changed DESC').all() as unknown as Head[]).map(this.#line) }
  get(id: string): UserNote {
    const r = this.#row(id), title = r.session ? this.#o.title(r.session) : null, offer = r.offer ? JSON.parse(r.offer) as Offer : null
    return {
      ...this.#line({ ...r, offered: r.offer ? 1 : 0, letters: r.text.length }), text: r.text, mark: markOf(r.text), ...(this.#open.has(id) ? { working: true as const } : {}), ...(title === null ? {} : { from: { sessionId: r.session!, title } }),
      ...(offer ? { offered: { ask: offer.ask, name: offer.name, at: offer.at, pieces: this.#pieces(offer, r.text).map((p) => p.piece) } } : {}),
    }
  }
  #told(id: string): UserNote { this.#o.onChange(this.list()); return this.get(id) }
  #clean(text: string): string {
    const t = text.replace(/\r\n?/g, '\n').replaceAll('\0', '')
    if (t.length > NOTE_LIMITS.letters) throw new Error(`This is too long for one note. ${NOTE_LIMITS.letters.toLocaleString('en-GB')} letters are the most.`)
    return t
  }
  #add(text: string, more: { session?: string; at?: string; changed?: string; pinned?: boolean } = {}): string {
    if (!text.trim()) throw new Error('Write something first.')
    if ((this.#o.db.prepare('SELECT count(*) AS n FROM notes').get() as { n: number }).n >= NOTE_LIMITS.most) throw new Error(`${NOTE_LIMITS.most.toLocaleString('en-GB')} notes are the most. Delete one first.`)
    const id = randomUUID(), at = more.at ?? this.#now()
    this.#o.db.prepare('INSERT INTO notes (id, text, at, changed, pinned, session) VALUES (?, ?, ?, ?, ?, ?)').run(id, text, at, more.changed ?? at, more.pinned ? 1 : 0, more.session ?? null)
    return id
  }
  write(i: { id?: string; text: string; mark?: string }): UserNote {
    const text = this.#clean(i.text)
    if (i.id === undefined) return this.#told(this.#add(text))
    const r = this.#fresh(i.id, i.mark)
    if (r.text === text) return this.get(i.id)
    this.#change(r, text, 'written')
    return this.#told(i.id)
  }
  #fresh(id: string, mark: string | undefined): Row { const r = this.#row(id); if (markOf(r.text) !== mark) throw new Error(CHANGED); return r }
  /** Everything that changes a text goes through here, so there is always a way back. */
  #change(r: Row, text: string, why: NotePast['why'], offer: Offer | null | undefined = undefined): void {
    const { db } = this.#o, last = db.prepare('SELECT at, text FROM note_past WHERE note = ? ORDER BY n DESC LIMIT 1').get(r.id) as { at: string; text: string } | undefined, now = this.#now()
    db.exec('BEGIN')
    try {
      // Before the AI or an old state changes it, always. While somebody writes, only now and then.
      if (r.text.trim() && r.text !== last?.text && (why !== 'written' || Date.parse(now) - Date.parse(last?.at ?? r.at) >= EVERY_MS)) {
        db.prepare('INSERT INTO note_past (note, at, why, text) VALUES (?, ?, ?, ?)').run(r.id, now, why, r.text)
        this.#trim(r.id)
      }
      db.prepare('UPDATE notes SET text = ?, changed = ? WHERE id = ?').run(text, now, r.id)
      if (offer !== undefined) this.#offer(r.id, offer)
      db.exec('COMMIT')
    } catch (e) { db.exec('ROLLBACK'); throw e }
  }
  #trim(id: string): void {
    let room = PAST_LETTERS
    for (const [i, p] of (this.#o.db.prepare('SELECT n, length(text) AS letters FROM note_past WHERE note = ? ORDER BY n DESC').all(id) as { n: number; letters: number }[]).entries()) if (i >= NOTE_LIMITS.past || (room -= p.letters) < 0) this.#o.db.prepare('DELETE FROM note_past WHERE n = ?').run(p.n)
  }
  /** For the AI: a short number that stays with each note, in place of its long sign. The newest first. */
  numbered(): { n: number; id: string; title: string; changed: string }[] {
    return (this.#o.db.prepare('SELECT rowid AS n, id, substr(text, 1, 2000) AS text, changed FROM notes ORDER BY changed DESC').all() as unknown as { n: number; id: string; text: string; changed: string }[]).map(({ n, id, text, changed }) => ({ n, id, title: headOf(text).title, changed }))
  }
  textOf(id: string): string { return this.#row(id).text }
  pin(id: string, pinned: boolean): NoteLine { this.#row(id); this.#o.db.prepare('UPDATE notes SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, id); return this.#told(id) }
  find(text: string): { id: string; title: string; line: number; piece: string }[] {
    const words = fold(text).split(/\s+/).filter(Boolean), out: { id: string; title: string; line: number; piece: string }[] = []
    if (!words.length) return out
    for (const r of this.#o.db.prepare('SELECT id, text FROM notes ORDER BY changed DESC').iterate() as Iterable<{ id: string; text: string }>) {
      const all = fold(r.text)
      if (!words.every((w) => all.includes(w))) continue
      // The line that has most of them.
      let best = 0, most = -1
      const lines = linesOf(r.text)
      for (const [i, l] of lines.entries()) { const f = fold(l), n = words.filter((w) => f.includes(w)).length; if (n > most) { most = n; best = i } }
      out.push({ id: r.id, title: headOf(r.text).title, line: best + 1, piece: around(lines[best]!, words) })
      if (out.length >= NOTE_LIMITS.find) break
    }
    return out
  }

  // Earlier states

  past(id: string): NotePast[] { this.#row(id); return (this.#o.db.prepare('SELECT n, at, why, length(text) AS letters, substr(text, 1, 2000) AS text FROM note_past WHERE note = ? ORDER BY n DESC').all(id) as unknown as (Omit<Old, 'note'> & { letters: number })[]).map(({ n, at, why, letters, text }) => { const h = headOf(text); return { n, at, why, letters, start: `${h.title} ${h.start}`.trim().slice(0, 160) } }) }
  old(id: string, n: number): string { const r = this.#o.db.prepare('SELECT text FROM note_past WHERE note = ? AND n = ?').get(id, n) as { text: string } | undefined; if (!r) throw new Error('This earlier state is no longer there.'); return r.text }
  restore(id: string, n: number, mark: string): UserNote { const r = this.#fresh(id, mark), text = this.old(id, n); if (text !== r.text) this.#change(r, text, 'back'); return this.#told(id) }

  remove(id: string): void {
    const { db } = this.#o, row = this.#row(id), past = db.prepare('SELECT * FROM note_past WHERE note = ? ORDER BY n').all(id) as unknown as Old[]
    this.stop(id)
    db.exec('BEGIN')
    try { db.prepare('DELETE FROM note_past WHERE note = ?').run(id); db.prepare('DELETE FROM notes WHERE id = ?').run(id); db.exec('COMMIT') } catch (e) { db.exec('ROLLBACK'); throw e }
    this.#just.set(id, { row, past, clock: setTimeout(() => this.#just.delete(id), REGRET_MS).unref() })
    this.#o.onChange(this.list())
  }
  back(id: string): UserNote {
    const was = this.#just.get(id), { db } = this.#o
    if (!was) throw new Error('This note can’t be brought back any more.')
    const { row: r, past } = was
    db.exec('BEGIN')
    try {
      db.prepare('INSERT INTO notes (id, text, at, changed, pinned, session, offer) VALUES (?, ?, ?, ?, ?, ?, ?)').run(r.id, r.text, r.at, r.changed, r.pinned, r.session, r.offer)
      for (const p of past) db.prepare('INSERT INTO note_past (note, at, why, text) VALUES (?, ?, ?, ?)').run(p.note, p.at, p.why, p.text)
      db.exec('COMMIT')
    } catch (e) { db.exec('ROLLBACK'); throw e }
    clearTimeout(was.clock); this.#just.delete(id)
    return this.#told(id)
  }

  // From a chat, and out of a file with everything

  keep(sessionId: string, words: string, id?: string): UserNote {
    const text = this.#clean(words).trim()
    if (!text) throw new Error('There are no words in this answer to keep.')
    if (id === undefined) return this.#told(this.#add(text, { session: sessionId }))
    const r = this.#row(id)
    this.#change(r, this.#clean(r.text.trim() ? `${r.text.trimEnd()}\n\n${text}\n` : text), 'written')
    return this.#told(id)
  }
  whole(): { text: string; at: string; changed: string; pinned?: true }[] { return (this.#o.db.prepare('SELECT text, at, changed, pinned FROM notes ORDER BY at').all() as unknown as Row[]).map((r) => ({ text: r.text, at: r.at, changed: r.changed, ...(r.pinned ? { pinned: true as const } : {}) })) }
  bring(n: { text: string; at: string; changed: string; pinned?: boolean }): void { this.#told(this.#add(this.#clean(n.text), n)) }

  // Help of the AI

  #offer(id: string, o: Offer | null): void { this.#o.db.prepare('UPDATE notes SET offer = ? WHERE id = ?').run(o ? JSON.stringify(o) : null, id) }
  #pieces(o: Offer, now: string): ReturnType<typeof shown> {
    const base = linesOf(o.base), to = linesOf(o.text), here = linesOf(now), whole = (a: string[], b: string[]): Span[] => [{ at: 0, was: a, now: b }]
    // Where two texts have nothing in common, the change is one piece.
    return shown(spans(base, to) ?? whole(base, to), o.base === now ? [] : spans(base, here) ?? whole(base, here))
  }
  help(i: { id: string; mark: string; ask: string; part?: { from: number; to: number } }, by: { modelId: string; name: string }): void {
    const r = this.#fresh(i.id, i.mark), part = i.part ?? { from: 0, to: r.text.length }, here = this.#o.here(by.modelId)
    if (part.from > part.to || part.to > r.text.length) throw new Error(CHANGED)
    if (this.#open.has(i.id)) throw new Error('The AI works on this note already. Wait for it, or stop it.')
    if (here && [...this.#open.values()].some((o) => o.here)) throw new Error('The AI works on another note. Wait for it, or stop it.')
    const abort = new AbortController(), { id } = i
    this.#open.set(id, { abort, here })
    this.#o.onHelp({ id, letters: 0 })
    let letters = 0, told = 0
    const run = async (): Promise<string | undefined> => {
      const a = await this.#o.ask(by.modelId, orderFor(r.text, i.ask, part), part.to - part.from, abort.signal, (d) => {
        letters = d.again ? 0 : letters + (d.text?.length ?? 0)
        if (Date.now() - told > 250) { told = Date.now(); this.#o.onHelp({ id, letters }) }
      })
      abort.signal.throwIfAborted()
      // Half a text would look as if the AI wanted to delete the rest.
      if (a.cut) throw new Error('The text was too long for this model. Mark a smaller part. Your note is unchanged.')
      const text = this.#clean(withAnswer(r.text, part, a.text))
      if (text === r.text) return 'The AI found nothing to change.'
      this.#row(id)
      this.#offer(id, { ask: i.ask, name: by.name, at: this.#now(), base: r.text, text })
      return undefined
    }
    void run().catch((e: unknown) => (abort.signal.aborted ? undefined : message(e))).then((why) => {
      if (this.#open.get(id)?.abort !== abort) return
      this.#open.delete(id)
      this.#o.onHelp({ id, ...(why ? { why } : {}) })
      this.#o.onChange(this.list())
    }).catch((e: unknown) => console.error('notes:', message(e)))
  }
  stop(id: string): void { const o = this.#open.get(id); if (!o) return; o.abort.abort(); this.#open.delete(id); this.#o.onHelp({ id }) }
  #waiting(id: string): { r: Row; o: Offer } { const r = this.#row(id); if (!r.offer) throw new Error(NO_OFFER); return { r, o: JSON.parse(r.offer) as Offer } }
  /** Puts it onto the text as it is now, so what the user wrote meanwhile stays. */
  take(id: string, piece?: string): UserNote {
    const { r, o } = this.#waiting(id), all = this.#pieces(o, r.text), chosen = piece === undefined ? all.filter((p) => p.to) : all.filter((p) => p.piece.id === piece)
    if (piece !== undefined && !chosen.length) throw new Error(NO_OFFER)
    if (!chosen.length || !chosen[0]!.to) throw new Error('You changed this place yourself meanwhile, so it can’t be taken any more.')
    const text = this.#clean(applied(linesOf(r.text), chosen.map((p) => p.to!)).join('\n')), base = applied(linesOf(o.base), chosen.map((p) => p.span)).join('\n')
    this.#change(r, text, 'offer', base === o.text ? null : { ...o, base })
    return this.#told(id)
  }
  leave(id: string, piece?: string): UserNote {
    const { r, o } = this.#waiting(id), all = this.#pieces(o, r.text), rest = piece === undefined ? [] : all.filter((p) => p.piece.id !== piece)
    if (rest.length === all.length) throw new Error(NO_OFFER)
    const text = applied(linesOf(o.base), rest.map((p) => p.span)).join('\n')
    this.#offer(id, rest.length ? { ...o, text } : null)
    return this.#told(id)
  }
  close(): void { for (const o of this.#open.values()) o.abort.abort(); this.#open.clear(); for (const j of this.#just.values()) clearTimeout(j.clock); this.#just.clear() }
}
