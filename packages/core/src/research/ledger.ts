import type { DatabaseSync } from 'node:sqlite'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { same } from '../web/web.ts'
import { alike, Lookup, numbersIn } from './text.ts'

export interface Source { key: string; address: string; title: string; site: string; date?: string; by?: string; picture?: string; /** Only what the search service gave out of the page was read. */ excerpt?: boolean }
export interface Note { id: number; question: string; page: string; claim: string; /** Copied from the page by the app. */ quote: string; /** Says the same as this earlier note. */ double?: number; /** Notes that say something else. */ against?: number[] }

/** What a research has read and noted. All of it is on the disk, so a run can go on after a crash and never needs it in a window of a model. */
export class Ledger {
  #db: DatabaseSync
  constructor(db: DatabaseSync) {
    this.#db = db
    db.exec(`
      CREATE TABLE IF NOT EXISTS research (message TEXT PRIMARY KEY, session TEXT NOT NULL, value TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS research_pages (message TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, words BLOB, PRIMARY KEY (message, key)) STRICT;
      CREATE TABLE IF NOT EXISTS research_notes (id INTEGER PRIMARY KEY, message TEXT NOT NULL, value TEXT NOT NULL) STRICT;
      CREATE INDEX IF NOT EXISTS research_notes_message ON research_notes(message);
    `)
  }
  save(message: string, session: string, value: unknown): void { this.#db.prepare('INSERT INTO research VALUES (?, ?, ?) ON CONFLICT(message) DO UPDATE SET value = excluded.value').run(message, session, JSON.stringify(value)) }
  load<T>(message: string): T | null { const r = this.#db.prepare('SELECT value FROM research WHERE message = ?').get(message); try { return r ? (JSON.parse(String(r.value)) as T) : null } catch { return null } }
  /** All of it together or nothing, so a crash leaves no page without its notes. */
  together(work: () => void): void { this.#db.exec('BEGIN IMMEDIATE'); try { work(); this.#db.exec('COMMIT') } catch (e) { this.#db.exec('ROLLBACK'); throw e } }

  addPage(message: string, s: Source, words: string): void { this.#db.prepare('INSERT OR REPLACE INTO research_pages VALUES (?, ?, ?, ?)').run(message, s.key, JSON.stringify(s), deflateRawSync(Buffer.from(words.slice(0, 400_000)))) }
  pages(message: string): Map<string, Source> { return new Map(this.#db.prepare('SELECT value FROM research_pages WHERE message = ?').all(message).map((r) => { const s = JSON.parse(String(r.value)) as Source; return [s.key, s] })) }
  words(message: string, key: string): string { const r = this.#db.prepare('SELECT words FROM research_pages WHERE message = ? AND key = ?').get(message, key); return r?.words ? inflateRawSync(r.words as Uint8Array).toString('utf8') : '' }

  notes(message: string, question?: string): Note[] { return this.#db.prepare('SELECT id, value FROM research_notes WHERE message = ? ORDER BY id').all(message).map((r) => ({ ...(JSON.parse(String(r.value)) as Omit<Note, 'id'>), id: Number(r.id) })).filter((n) => !question || n.question === question) }
  /** A note that says what another one says is kept as its double: it brings a second source, and no second sentence. */
  addNote(message: string, n: Omit<Note, 'id' | 'double' | 'against'>): void {
    const figures = (s: string): string => numbersIn(s).map((f) => f.text).sort().join(' ')
    const twin = this.notes(message, n.question).find((o) => !o.double && ((o.page === n.page && o.quote === n.quote) || (alike(o.claim, n.claim) >= 0.75 && figures(o.claim) === figures(n.claim))))
    if (twin?.page === n.page) return
    this.#db.prepare('INSERT INTO research_notes (message, value) VALUES (?, ?)').run(message, JSON.stringify({ ...n, ...(twin ? { double: twin.id } : {}) }))
  }
  /** These two say something different about the same thing. */
  oppose(message: string, a: number, b: number): void {
    for (const [id, other] of [[a, b], [b, a]] as const) { const n = this.notes(message).find((x) => x.id === id); if (!n || n.against?.includes(other)) continue; const { id: _, ...rest } = n; this.#db.prepare('UPDATE research_notes SET value = ? WHERE id = ?').run(JSON.stringify({ ...rest, against: [...(n.against ?? []), other] }), id) }
  }
  /** Looks every quote up again in the page as it was read. */
  proved(message: string): (n: Note) => boolean {
    const pages = new Map<string, Lookup>()
    return (n) => { let p = pages.get(n.page); if (!p) { p = new Lookup(this.words(message, n.page)); pages.set(n.page, p) } return p.find(n.quote) !== null }
  }
  /** The report stands. Its notes stay for questions about it, the whole pages are no longer needed. */
  lighten(message: string): void { this.#db.prepare('UPDATE research_pages SET words = NULL WHERE message = ?').run(message) }
  forget(session: string): void {
    for (const r of this.#db.prepare('SELECT message FROM research WHERE session = ?').all(session)) for (const t of ['research_pages', 'research_notes', 'research']) this.#db.prepare(`DELETE FROM ${t} WHERE message = ?`).run(r.message as string)
  }
}
export const keyOf = same
