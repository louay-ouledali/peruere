import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Seen } from '@app/shared'

/** What each bot noted of the screen: a short list in a table of its own. It goes nowhere from here. */
export const SEEN_MOST = 200, SEEN_DAYS = 14
/** So long after the last look the same thing still counts as going on. */
const SAME_MS = 30 * 60_000

export class SeenList {
  #db: DatabaseSync
  constructor(db: DatabaseSync) {
    this.#db = db
    db.exec('CREATE TABLE IF NOT EXISTS screen_seen (id TEXT PRIMARY KEY, bot TEXT NOT NULL, since TEXT NOT NULL, till TEXT NOT NULL, program TEXT NOT NULL, words TEXT NOT NULL) STRICT')
  }
  #trim(bot: string, now: Date): void {
    this.#db.prepare('DELETE FROM screen_seen WHERE till < ?').run(new Date(now.getTime() - SEEN_DAYS * 86_400_000).toISOString())
    this.#db.prepare('DELETE FROM screen_seen WHERE bot = ? AND id NOT IN (SELECT id FROM screen_seen WHERE bot = ? ORDER BY till DESC LIMIT ?)').run(bot, bot, SEEN_MOST)
  }
  /** The newest first. */
  list(bot: string, now: Date): Seen[] {
    this.#trim(bot, now)
    return (this.#db.prepare('SELECT id, since, till, program, words FROM screen_seen WHERE bot = ? ORDER BY till DESC').all(bot) as { id: string; since: string; till: string; program: string; words: string }[])
      .map((r) => ({ id: r.id, from: r.since, to: r.till, program: r.program, words: r.words }))
  }
  add(bot: string, program: string, words: string, now: Date): void {
    const last = this.list(bot, now)[0], at = now.toISOString()
    if (last && last.program === program && last.words === words && now.getTime() - Date.parse(last.to) <= SAME_MS) this.#db.prepare('UPDATE screen_seen SET till = ? WHERE id = ?').run(at, last.id)
    else this.#db.prepare('INSERT INTO screen_seen (id, bot, since, till, program, words) VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), bot, at, at, program, words)
    this.#trim(bot, now)
  }
  forget(bot: string, id?: string): void {
    if (id) this.#db.prepare('DELETE FROM screen_seen WHERE bot = ? AND id = ?').run(bot, id)
    else this.#db.prepare('DELETE FROM screen_seen WHERE bot = ?').run(bot)
  }
}
