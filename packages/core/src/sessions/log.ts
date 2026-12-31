import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { AppEvent, EventBody, Hit } from '@app/shared'

/** The events that hold words of the user or of an answer. */
export const SAID: AppEvent['type'][] = ['message.user', 'message.added', 'answer.step', 'answer.done', 'answer.stopped', 'answer.failed']

/** Events with much text, read again and again while a model works. What they hold is parsed once. The others are parsed each time, because some of them are changed by whoever reads them. */
const HEAVY: ReadonlySet<string> = new Set<AppEvent['type']>(['tool.done', 'answer.step', 'answer.done', 'message.user'])
/** So many sessions stay at hand: the ones somebody works in. */
const AT_HAND = 4
interface Row { seq: number; at: string; session: string; type: string; body: string; /** Taken apart already. */ is?: object }

/**
 * The one log everything else is built from. An event is on the disk before it takes effect,
 * so after a crash or a power cut the app rebuilds the same state, and a phone can ask for
 * "everything after number N".
 */
export class EventLog {
  readonly db: DatabaseSync
  #insert: StatementSync
  #after: StatementSync
  #ofSession: StatementSync
  #listeners = new Map<(e: AppEvent) => void, boolean>()
  /** The rows of the sessions read last, the newest at the end. Nothing else writes into the table, so they are always as on the disk. */
  #hand = new Map<string, Row[]>()
  /** The chats that aren't kept, whole, and nowhere else. A deleted one stays here without its rows, so nothing that comes late ends up on the disk. */
  #unkept = new Map<string, Row[]>()
  #unkeptPartial = new Map<string, { session: string; text: string; thinking: string }>()
  #unkeptSeq = 0

  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 5000;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        session TEXT NOT NULL,
        type TEXT NOT NULL,
        body TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS events_session ON events(session, seq);
      CREATE TABLE IF NOT EXISTS partial (message TEXT PRIMARY KEY, session TEXT NOT NULL, text TEXT NOT NULL, thinking TEXT NOT NULL) STRICT;
    `)
    this.#insert = this.db.prepare('INSERT INTO events (at, session, type, body) VALUES (?, ?, ?, ?)')
    this.#after = this.db.prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT ?')
    this.#ofSession = this.db.prepare('SELECT * FROM events WHERE session = ? ORDER BY seq')
  }

  /** From now on nothing of this chat is written down. Only for one that has no events yet. */
  keepOut(sessionId: string): void { if (!this.#unkept.has(sessionId)) this.#unkept.set(sessionId, []) }
  isUnkept(sessionId: string): boolean { return this.#unkept.has(sessionId) }
  /** The numbers of such a chat only count within it. */
  #aside(sessionId: string, at: string, { type, ...rest }: EventBody): AppEvent {
    const seq = ++this.#unkeptSeq
    this.#unkept.get(sessionId)!.push({ seq, at, session: sessionId, type, body: JSON.stringify(rest) })
    return { ...rest, type, seq, at, sessionId } as AppEvent
  }
  #tell(event: AppEvent): void {
    const unkept = this.#unkept.has(event.sessionId)
    for (const [listener, whole] of this.#listeners) if (whole || !unkept) listener(event)
  }

  append(sessionId: string, body: EventBody): AppEvent {
    if (this.#unkept.has(sessionId)) { const event = this.#aside(sessionId, new Date().toISOString(), body); this.#tell(event); return event }
    const at = new Date().toISOString()
    const { type, ...rest } = body
    const text = JSON.stringify(rest), seq = Number(this.#insert.run(at, sessionId, type, text).lastInsertRowid)
    const event = { ...body, seq, at, sessionId } as AppEvent
    this.#hand.get(sessionId)?.push({ seq, at, session: sessionId, type, body: text })
    this.#tell(event)
    return event
  }

  /**
   * Several events that belong together: after a crash either all of them are there or none.
   * One that brings its own time is a copy of something old. It is written down, but nobody is told, because it is no news.
   */
  appendAll(all: [sessionId: string, body: EventBody, from?: string][]): AppEvent[] {
    const now = new Date().toISOString()
    if (all.length && all.every(([id]) => this.#unkept.has(id))) {
      const events = all.map(([id, body, at = now]) => this.#aside(id, at, body))
      for (const [i, event] of events.entries()) if (!all[i]![2]) this.#tell(event)
      return events
    }
    if (all.some(([id]) => this.#unkept.has(id))) throw new Error('A chat that isn\'t kept can\'t be written down together with others.')
    let events: AppEvent[]
    const rows: Row[] = []
    this.db.exec('BEGIN IMMEDIATE')
    try {
      events = all.map(([sessionId, body, at = now]) => { const { type, ...rest } = body; const text = JSON.stringify(rest), seq = Number(this.#insert.run(at, sessionId, type, text).lastInsertRowid); rows.push({ seq, at, session: sessionId, type, body: text }); return { ...body, seq, at, sessionId } as AppEvent })
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    for (const r of rows) this.#hand.get(r.session)?.push(r)
    for (const [i, event] of events.entries()) if (!all[i]![2]) this.#tell(event)
    return events
  }

  after(seq: number, limit = 10_000): AppEvent[] {
    return this.#after.all(seq, limit).map(read)
  }
  ofSession(id: string): AppEvent[] {
    const aside = this.#unkept.get(id), rows = aside ?? this.#hand.get(id) ?? this.#ofSession.all(id).map((r): Row => ({ seq: Number(r.seq), at: r.at as string, session: r.session as string, type: r.type as string, body: r.body as string }))
    if (!aside) { this.#hand.delete(id); this.#hand.set(id, rows) }
    for (const old of [...this.#hand.keys()].slice(0, -AT_HAND)) this.#hand.delete(old)
    return rows.map((r) => {
      if (!HEAVY.has(r.type)) return read(r)
      // The words are now in what was taken apart. They don't stay twice.
      if (!r.is) { r.is = JSON.parse(r.body) as object; r.body = '' }
      return { ...r.is, type: r.type, seq: r.seq, at: r.at, sessionId: r.session } as AppEvent
    })
  }
  /**
   * All events of these types, without reading the words of the others: the output of commands makes up most of a log,
   * and at the start nobody needs it. Where `whole` doesn't name the type, only the time and the session are filled in.
   */
  *outline(types: AppEvent['type'][], whole: AppEvent['type'][]): Generator<AppEvent> {
    const marks = (all: string[]): string => all.map(() => '?').join(', ')
    const rows = this.db.prepare(`SELECT seq, at, session, type, CASE WHEN type IN (${marks(whole)}) THEN body ELSE '{}' END AS body FROM events WHERE type IN (${marks(types)}) ORDER BY seq`)
    for (const row of rows.iterate(...whole, ...types)) yield read(row)
  }
  /** What the user and the model said, without thoughts, calls and output, and what went out of sight again. With `instead` the message is an answer that took the place of that one. */
  *words(): Generator<{ seq: number; type: AppEvent['type']; sessionId: string; messageId: string; text: string; instead: string | null }> {
    for (const row of this.db.prepare(`SELECT seq, type, session AS sessionId, body ->> '$.messageId' AS messageId, coalesce(body ->> '$.text', '') AS text, body ->> '$.instead' AS instead FROM events WHERE type IN (${SAID.map(() => '?').join(', ')}, 'answer.started', 'session.rewound', 'session.returned') ORDER BY seq`).iterate(...SAID)) yield row as never
  }
  /** The words of one event. */
  /** The message of an event with words, if it is one. */
  messageOf(seq: number): string | undefined { const id = this.db.prepare("SELECT body ->> '$.messageId' AS id FROM events WHERE seq = ?").get(seq)?.id; return typeof id === 'string' ? id : undefined }
  textOf(seq: number): string { return String(this.db.prepare("SELECT body ->> '$.text' AS text FROM events WHERE seq = ?").get(seq)?.text ?? '') }
  *all(): Generator<AppEvent> {
    let seq = 0
    for (;;) {
      const page = this.after(seq, 2_000)
      if (page.length === 0) return
      yield* page
      seq = page.at(-1)!.seq
    }
  }

  /** The words written so far. Replaced every second or two while a model answers, removed when the answer is in the log. */
  savePartial(sessionId: string, messageId: string, text: string, thinking: string): void {
    if (this.#unkept.has(sessionId)) { this.#unkeptPartial.set(messageId, { session: sessionId, text, thinking }); return }
    this.db.prepare('INSERT INTO partial VALUES (?, ?, ?, ?) ON CONFLICT(message) DO UPDATE SET text = excluded.text, thinking = excluded.thinking').run(messageId, sessionId, text, thinking)
  }
  partial(messageId: string): { text: string; thinking: string } | null {
    const aside = this.#unkeptPartial.get(messageId)
    if (aside) return { text: aside.text, thinking: aside.thinking }
    const row = this.db.prepare('SELECT text, thinking FROM partial WHERE message = ?').get(messageId) as { text: string; thinking: string } | undefined
    return row ? { text: row.text, thinking: row.thinking } : null
  }
  clearPartial(messageId: string): void {
    if (this.#unkeptPartial.delete(messageId)) return
    this.db.prepare('DELETE FROM partial WHERE message = ?').run(messageId)
  }

  /** Forgets a session for good: its words leave the disk, only the fact that it was deleted stays. */
  erase(sessionId: string): void {
    if (this.#unkept.has(sessionId)) {
      this.#unkept.set(sessionId, [])
      for (const [id, p] of this.#unkeptPartial) if (p.session === sessionId) this.#unkeptPartial.delete(id)
      return
    }
    this.#hand.delete(sessionId)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare("DELETE FROM events WHERE session = ? AND type <> 'session.deleted'").run(sessionId)
      this.db.prepare('DELETE FROM partial WHERE session = ?').run(sessionId)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }

  /** What was found in a deleted chat and stands in other chats as a copy goes too: the piece, its title and its line in what the model read. */
  unfound(chat: string): void {
    const change = this.db.prepare('UPDATE events SET body = ? WHERE seq = ?')
    for (const r of this.db.prepare("SELECT seq, body FROM events WHERE type = 'tool.done' AND instr(body, ?) > 0").all(`"id":"${chat}"`) as { seq: number; body: string }[]) {
      const body = JSON.parse(r.body) as { output: string; hits?: Hit[] }
      let any = false
      for (const h of body.hits ?? []) {
        if (h.go.to !== 'chat' || h.go.id !== chat) continue
        any = true; h.title = 'Deleted'; h.piece = ''; h.go = { to: 'chat' }; delete h.fileId; delete h.messageId
        body.output = body.output.replace(new RegExp(`^\\[${h.n}\\] .*$`, 'm'), `[${h.n}] Something that was deleted.`)
      }
      if (any) change.run(JSON.stringify(body), r.seq)
    }
    this.#hand.clear()
  }

  /** Tells what was written down. Chats that aren't kept are left out, unless `whole` is said. Whoever says it must not write anything of them. */
  onAppend(listener: (e: AppEvent) => void, whole = false): () => void {
    this.#listeners.set(listener, whole)
    return () => this.#listeners.delete(listener)
  }
  close(): void {
    this.db.close()
  }
}

function read(row: Record<string, unknown> | Row): AppEvent {
  return { ...JSON.parse(row.body as string), type: row.type, seq: Number(row.seq), at: row.at, sessionId: row.session } as AppEvent
}
