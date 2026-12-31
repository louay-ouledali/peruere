import { randomBytes, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { ChatFile, Half, Push, WaitingMessage } from '@app/shared'
import type { AppKeys } from './proof.ts'

/** A phone nobody used for this long has to be paired again. */
const FORGET_DAYS = 90
export interface Door { address: string; port: number; key: string; certificate: string; on: boolean }
export interface Known { id: string; name: string; since: string; seen: string }

/** What the app remembers about phones: where the door is, who has a key, and which messages wait. Of a phone's keys only the public halves are kept. */
export class Book {
  #db: DatabaseSync
  #now: () => number
  constructor(db: DatabaseSync, now: () => number = Date.now) {
    this.#db = db
    this.#now = now
    db.exec(`CREATE TABLE IF NOT EXISTS phone_door (one INTEGER PRIMARY KEY CHECK (one = 1), json TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS phones (id TEXT PRIMARY KEY, name TEXT NOT NULL, digest BLOB NOT NULL, since TEXT NOT NULL, seen TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS phone_messages (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, phone TEXT NOT NULL, session TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL, state TEXT NOT NULL, held TEXT) STRICT;
      CREATE TABLE IF NOT EXISTS phone_reminders (n INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT NOT NULL, json TEXT NOT NULL, at INTEGER NOT NULL) STRICT;`)
    const columns = db.prepare('PRAGMA table_info(phones)').all().map((c) => c.name)
    for (const c of ['phone_key', 'owner_key']) if (!columns.includes(c)) db.exec(`ALTER TABLE phones ADD COLUMN ${c} TEXT`)
    // Phones used to come through a page in a browser. Without keys of their own they can't come in any more.
    db.exec('DELETE FROM phones WHERE phone_key IS NULL')
    if (!db.prepare('PRAGMA table_info(phone_messages)').all().some((c) => c.name === 'files')) db.exec('ALTER TABLE phone_messages ADD COLUMN files TEXT')
    if (!db.prepare('PRAGMA table_info(phone_messages)').all().some((c) => c.name === 'half')) db.exec('ALTER TABLE phone_messages ADD COLUMN half TEXT')
    // The app ended in the short moment between taking a message and writing it to the chat. Sending it again could do the work twice.
    db.prepare("UPDATE phone_messages SET state = 'waiting', held = ? WHERE state = 'going'").run('The app closed while it was being sent. Look in the chat whether it arrived.')
  }
  #time(): string { return new Date(this.#now()).toISOString() }

  get door(): Door | null { const r = this.#db.prepare('SELECT json FROM phone_door').get(); return r ? (JSON.parse(r.json as string) as Door) : null }
  set door(d: Door) { this.#db.prepare('INSERT OR REPLACE INTO phone_door VALUES (1, ?)').run(JSON.stringify(d)) }

  phones(): Known[] { return this.#db.prepare('SELECT id, name, since, seen FROM phones ORDER BY since').all() as unknown as Known[] }
  /** The app brings its own keys. Only their public halves are kept. The digest is from the time of the page, and the table still wants one. */
  add(name: string, keys: AppKeys): string {
    const id = randomUUID(), at = this.#time()
    this.#db.prepare('INSERT INTO phones (id, name, digest, since, seen, phone_key, owner_key) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, name, randomBytes(32), at, at, keys.phone, keys.owner)
    return id
  }
  keys(id: string): { known: Known; keys: AppKeys } | null {
    const r = this.#db.prepare('SELECT name, since, seen, phone_key, owner_key FROM phones WHERE id = ?').get(id)
    if (!r || this.#old(id, r.seen as string)) return null
    return { known: { id, name: r.name as string, since: r.since as string, seen: r.seen as string }, keys: { phone: r.phone_key as string, owner: r.owner_key as string } }
  }
  #old(id: string, seen: string): boolean { const old = Date.parse(seen) < this.#now() - FORGET_DAYS * 86_400_000; if (old) this.remove(id); return old }
  has(id: string): boolean { return !!this.#db.prepare('SELECT 1 FROM phones WHERE id = ?').get(id) }
  saw(id: string): void { this.#db.prepare('UPDATE phones SET seen = ? WHERE id = ?').run(this.#time(), id) }
  /** What it sent and nobody read yet goes too: a removed phone may be a stolen one. Gives back the files of those messages. */
  remove(id: string): string[] {
    const files = this.#db.prepare("SELECT files FROM phone_messages WHERE phone = ? AND state = 'waiting' AND files IS NOT NULL").all(id).flatMap((r) => (JSON.parse(r.files as string) as ChatFile[]).map((f) => f.id))
    this.#db.prepare('DELETE FROM phones WHERE id = ?').run(id)
    this.#db.prepare('DELETE FROM phone_reminders WHERE phone = ?').run(id)
    this.#db.prepare("DELETE FROM phone_messages WHERE phone = ? AND state = 'waiting'").run(id)
    return files
  }

  /** A reminder for a phone that isn't there right now. */
  remind(phone: string, news: Push['schedule.news']): void {
    // Also those of a phone that never comes back.
    this.#db.prepare('DELETE FROM phone_reminders WHERE at <= ?').run(this.#now() - 86_400_000)
    this.#db.prepare('INSERT INTO phone_reminders (phone, json, at) VALUES (?, ?, ?)').run(phone, JSON.stringify(news), this.#now())
  }
  /** What waited for this phone, each one only this once. After a day it says nothing any more. */
  reminders(phone: string): Push['schedule.news'][] {
    const all = this.#db.prepare('SELECT json FROM phone_reminders WHERE phone = ? AND at > ? ORDER BY n').all(phone, this.#now() - 86_400_000)
    this.#db.prepare('DELETE FROM phone_reminders WHERE phone = ?').run(phone)
    return all.map((r) => JSON.parse(r.json as string) as Push['schedule.news'])
  }

  knows(id: string): boolean { return !!this.#db.prepare('SELECT 1 FROM phone_messages WHERE id = ?').get(id) }
  /** False when this message is already here. */
  take(phone: string, m: { id: string; sessionId: string; text: string; to?: Half }, files: ChatFile[] = []): boolean {
    return this.#db.prepare("INSERT OR IGNORE INTO phone_messages (id, phone, session, text, at, state, files, half) VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?)").run(m.id, phone, m.sessionId, m.text, this.#time(), files.length ? JSON.stringify(files) : null, m.to ?? null).changes > 0
  }
  waiting(): WaitingMessage[] { return this.#db.prepare("SELECT id, session AS sessionId, text, at, held, files, half FROM phone_messages WHERE state = 'waiting' ORDER BY n").all().map(({ files, half, ...m }) => ({ ...m, ...(half ? { to: half } : {}), ...(files ? { files: JSON.parse(files as string) as ChatFile[] } : {}) })) as unknown as WaitingMessage[] }
  /** From here on it is being sent, and nothing sends it a second time. */
  going(id: string): void { this.#db.prepare("UPDATE phone_messages SET state = 'going' WHERE id = ?").run(id) }
  back(id: string, held: string | null): void { this.#db.prepare("UPDATE phone_messages SET state = 'waiting', held = ? WHERE id = ?").run(held, id) }
  /** The words are in the chat now or gone. Only the id stays, to know the message when it comes again. */
  gone(id: string): void {
    this.#db.prepare("UPDATE phone_messages SET state = 'gone', text = '', held = NULL WHERE id = ?").run(id)
    this.#db.prepare("DELETE FROM phone_messages WHERE state = 'gone' AND n < (SELECT MAX(n) FROM phone_messages) - 2000").run()
  }
  hold(session: string, why: string): void { this.#db.prepare("UPDATE phone_messages SET held = ? WHERE session = ? AND state = 'waiting' AND held IS NULL").run(why, session) }
  forget(session: string): void { this.#db.prepare("UPDATE phone_messages SET state = 'gone', text = '', held = NULL WHERE session = ? AND state = 'waiting'").run(session) }
}
