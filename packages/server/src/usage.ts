import { DatabaseSync } from 'node:sqlite'

const DAY = 86_400_000
const day = (time: number) => new Date(time).toISOString().slice(0, 10)

export interface Counts { read: number; written: number }

export class Usage {
  #db: DatabaseSync
  #now: () => number

  constructor(file: string, now = Date.now) {
    this.#db = new DatabaseSync(file)
    this.#now = now
    this.#db.exec(`
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS usage (
        day TEXT, person TEXT, model TEXT,
        requests INTEGER, tokens_read INTEGER, tokens_written INTEGER, seconds REAL,
        bot_requests INTEGER, bot_tokens_read INTEGER, bot_tokens_written INTEGER, bot_seconds REAL,
        PRIMARY KEY (day, person, model)
      );
    `)
    this.prune()
  }

  add(person: string, model: string, counts: Counts, seconds: number, bot: boolean): void {
    this.#db.prepare(`
      INSERT INTO usage VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(day, person, model) DO UPDATE SET
        requests = requests + 1,
        tokens_read = tokens_read + excluded.tokens_read,
        tokens_written = tokens_written + excluded.tokens_written,
        seconds = seconds + excluded.seconds,
        bot_requests = bot_requests + excluded.bot_requests,
        bot_tokens_read = bot_tokens_read + excluded.bot_tokens_read,
        bot_tokens_written = bot_tokens_written + excluded.bot_tokens_written,
        bot_seconds = bot_seconds + excluded.bot_seconds
    `).run(day(this.#now()), person, model, counts.read, counts.written, seconds,
      Number(bot), bot ? counts.read : 0, bot ? counts.written : 0, bot ? seconds : 0)
  }

  prune(): void {
    this.#db.prepare('DELETE FROM usage WHERE day < ?').run(day(this.#now() - 89 * DAY))
  }

  report(days: number) {
    this.prune()
    return this.#db.prepare('SELECT * FROM usage WHERE day >= ? ORDER BY day, person, model')
      .all(day(this.#now() - (days - 1) * DAY))
  }

  close(): void { this.#db.close() }
}
