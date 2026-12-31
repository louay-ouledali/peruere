import type { DatabaseSync } from 'node:sqlite'
import type { Cost, Spent, SpentOn } from '@app/shared'
import { isUnkept } from '../util/unkept.ts'
import type { Usage } from './prices.ts'

/** Under this name stands what chats that aren't kept have cost, all together. The money counts for the month, but no chat is named. */
const UNKEPT = 'unkept'

/** Every call to a cloud model, so the app can say what was spent, and stop at the budget. No words are kept here, only numbers. */
export class Spending {
  #db: DatabaseSync
  /** What each chat that isn't kept has cost, for its limit. Only in memory. */
  #aside = new Map<string, Spent>()
  constructor(db: DatabaseSync) {
    this.#db = db
    db.exec('CREATE TABLE IF NOT EXISTS spent (at TEXT NOT NULL, connection TEXT NOT NULL, model TEXT NOT NULL, label TEXT NOT NULL, read INTEGER NOT NULL, written INTEGER NOT NULL, usd REAL, reported INTEGER NOT NULL) STRICT')
    db.exec('CREATE INDEX IF NOT EXISTS spent_at ON spent (at)')
    // Older files don't say which session it was.
    if (!db.prepare('PRAGMA table_info(spent)').all().some((c) => c.name === 'session')) db.exec('ALTER TABLE spent ADD COLUMN session TEXT')
    db.exec('CREATE INDEX IF NOT EXISTS spent_session ON spent (session)')
  }
  add(connection: string, model: string, label: string, usage: Usage, cost: Cost | null, session: string): void {
    if (isUnkept()) {
      const { usd, reportedUsd, calls, unpriced } = this.#aside.get(session) ?? { usd: 0, reportedUsd: 0, calls: 0, unpriced: 0 }
      this.#aside.set(session, { usd: usd + (cost?.usd ?? 0), reportedUsd: reportedUsd + (cost?.from === 'provider' ? cost.usd : 0), calls: calls + 1, unpriced: unpriced + (cost ? 0 : 1) })
      session = UNKEPT
    }
    this.#db.prepare('INSERT INTO spent (at, connection, model, label, read, written, usd, reported, session) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(new Date().toISOString(), connection, model, label, usage.read + usage.cached, usage.written, cost?.usd ?? null, cost?.from === 'provider' ? 1 : 0, session)
  }
  /** The first moment of this month, on the user's clock. */
  since(): string { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString() }
  month(connection?: string): Spent {
    return this.#db.prepare(`SELECT ${SUMS} FROM spent WHERE at >= ?${connection === undefined ? '' : ' AND connection = ?'}`).get(this.since(), ...(connection === undefined ? [] : [connection])) as unknown as Spent
  }
  /** Everything a session has cost since it began. */
  session(id: string): Spent { return this.#aside.get(id) ?? this.#db.prepare(`SELECT ${SUMS} FROM spent WHERE session = ?`).get(id) as unknown as Spent }
  /** What these chats have cost from a moment on, in dollars. A price nobody knows counts as nothing. */
  from(sessions: string[], since: Date, until?: Date): number {
    const aside = sessions.reduce((n, id) => n + (this.#aside.get(id)?.usd ?? 0), 0)
    return aside + (this.#db.prepare(`SELECT coalesce(sum(usd), 0) AS usd FROM spent WHERE at >= ? AND at <= ? AND session IN (${sessions.map(() => '?').join(', ') || 'NULL'})`).get(since.toISOString(), until?.toISOString() ?? '9', ...sessions) as { usd: number }).usd
  }
  models(nameOf: (connection: string) => string): SpentOn[] {
    const rows = this.#db.prepare(`SELECT ${SUMS}, model AS modelId, max(label) AS label, connection, sum(read) AS readTokens, sum(written) AS writtenTokens FROM spent WHERE at >= ? GROUP BY connection, model ORDER BY usd DESC, calls DESC`).all(this.since()) as unknown as SpentOn[]
    return rows.map((r) => ({ ...r, connection: nameOf(r.connection) }))
  }
}
const SUMS = 'coalesce(sum(usd), 0) AS usd, coalesce(sum(CASE WHEN reported THEN usd END), 0) AS reportedUsd, count(*) AS calls, coalesce(sum(usd IS NULL), 0) AS unpriced'
