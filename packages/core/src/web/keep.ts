import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensure } from '../util/paths.ts'
import { isUnkept } from '../util/unkept.ts'

export type Kind = 'answer' | 'page' | 'picture' | 'tile'
const MINUTE = 60_000, DAY = 86_400_000
/** How long something counts as fresh. News gets old while one reads it. */
export const FRESH = { news: 15 * MINUTE, answer: DAY, page: 7 * DAY, picture: 30 * DAY, /** What the map service asks for at the least. */ tile: 7 * DAY, place: 14 * DAY } as const
export const MOST_BYTES = 200 * 2 ** 20
/** What chats that aren't kept read stays in memory, the newest of it. */
const MOST_ASIDE = 40 * 2 ** 20

/**
 * What was read on the web, in a file of its own, so it can be emptied without touching the sessions. Questions are kept only as a fingerprint.
 * Everything in here can be lost at any time. A broken file is replaced by an empty one.
 */
export class Keep {
  #db: DatabaseSync
  #most: number
  #now: () => number
  #bytes: number
  /** For chats that aren't kept. Their pages and pictures never reach the file, and are gone with the app. */
  #aside = new Map<string, { type: string; data: Buffer; until: number; at: number }>()
  #asideBytes = 0
  constructor(folder: string, most = MOST_BYTES, now: () => number = Date.now) {
    this.#most = most
    this.#now = now
    this.#db = new DatabaseSync(join(ensure(folder), 'web.db'))
    this.#db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = OFF;
      CREATE TABLE IF NOT EXISTS kept (kind TEXT NOT NULL, key TEXT NOT NULL, until INTEGER NOT NULL, used INTEGER NOT NULL, bytes INTEGER NOT NULL, type TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY (kind, key)) STRICT, WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS by_use ON kept (used);
      CREATE TABLE IF NOT EXISTS asked (service TEXT NOT NULL, day TEXT NOT NULL, times INTEGER NOT NULL, PRIMARY KEY (service, day)) STRICT;`)
    // When it was read. Files from before this was noted count as very old.
    if (!this.#db.prepare('PRAGMA table_info(kept)').all().some((c) => c.name === 'at')) this.#db.exec('ALTER TABLE kept ADD COLUMN at INTEGER NOT NULL DEFAULT 0')
    this.#db.prepare('DELETE FROM kept WHERE until < ?').run(now())
    this.#bytes = this.#sum()
  }
  #sum(): number { return Number((this.#db.prepare('SELECT coalesce(sum(bytes), 0) AS n FROM kept').get() as { n: number }).n) }
  static key(...parts: string[]): string { return createHash('sha256').update(JSON.stringify(parts)).digest('hex') }

  put(kind: Kind, key: string, type: string, data: Uint8Array, ms: number): void {
    if (isUnkept()) return this.#put(`${kind} ${key}`, type, data, ms)
    if (data.length > this.#most / 4) return
    const now = this.#now(), old = this.#db.prepare('SELECT bytes FROM kept WHERE kind = ? AND key = ?').get(kind, key) as { bytes: number } | undefined
    this.#db.prepare('INSERT OR REPLACE INTO kept (kind, key, until, used, bytes, type, data, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(kind, key, now + ms, now, data.length, type, data, now)
    this.#bytes += data.length - (old?.bytes ?? 0)
    if (this.#bytes > this.#most) this.#shrink()
  }
  #put(key: string, type: string, data: Uint8Array, ms: number): void {
    if (data.length > MOST_ASIDE / 4) return
    this.#asideBytes += data.length - (this.#aside.get(key)?.data.length ?? 0)
    this.#aside.delete(key); this.#aside.set(key, { type, data: Buffer.from(data), until: this.#now() + ms, at: this.#now() })
    for (const [old, a] of this.#aside) { if (this.#asideBytes <= MOST_ASIDE) break; this.#aside.delete(old); this.#asideBytes -= a.data.length }
  }
  /** `since`: nothing that was read before this moment. */
  get(kind: Kind, key: string, since = 0): { type: string; data: Buffer } | null {
    const row = this.#db.prepare('SELECT type, data, until, at FROM kept WHERE kind = ? AND key = ?').get(kind, key) as { type: string; data: Uint8Array; until: number; at: number } | undefined
    if (!row || row.until < this.#now() || row.at < since) {
      // Nobody else learns from it what such a chat read. The window asks for a picture by an id that only that chat told it.
      const a = isUnkept() || kind === 'picture' ? this.#aside.get(`${kind} ${key}`) : undefined
      return a && a.until >= this.#now() && a.at >= since ? { type: a.type, data: a.data } : null
    }
    // Not even that it was used again.
    if (!isUnkept()) this.#db.prepare('UPDATE kept SET used = ? WHERE kind = ? AND key = ?').run(this.#now(), kind, key)
    return { type: row.type, data: Buffer.from(row.data) }
  }
  putJson(kind: Kind, key: string, value: unknown, ms: number): void { this.put(kind, key, 'json', Buffer.from(JSON.stringify(value)), ms) }
  json<T>(kind: Kind, key: string, since?: number): T | null { const r = this.get(kind, key, since); if (!r) return null; try { return JSON.parse(r.data.toString('utf8')) as T } catch { return null } }

  /** Lets go of what is old first, then of what nobody used for the longest time. */
  #shrink(): void {
    this.#db.prepare('DELETE FROM kept WHERE until < ?').run(this.#now())
    this.#bytes = this.#sum()
    const goal = this.#most * 0.8, drop = this.#db.prepare('DELETE FROM kept WHERE kind = ? AND key = ?')
    while (this.#bytes > goal) {
      const rows = this.#db.prepare('SELECT kind, key, bytes FROM kept ORDER BY used LIMIT 50').all() as { kind: string; key: string; bytes: number }[]
      if (!rows.length) break
      for (const r of rows) { if (this.#bytes <= goal) break; drop.run(r.kind, r.key); this.#bytes -= r.bytes }
    }
  }
  /** One more request to a service today, and how many that makes. */
  count(service: string, add = 1): number {
    const day = new Date(this.#now()).toISOString().slice(0, 10)
    if (add) this.#db.prepare('INSERT INTO asked VALUES (?, ?, ?) ON CONFLICT(service, day) DO UPDATE SET times = times + excluded.times').run(service, day, add)
    this.#db.prepare('DELETE FROM asked WHERE day < ?').run(day)
    return (this.#db.prepare('SELECT times FROM asked WHERE service = ? AND day = ?').get(service, day) as { times: number } | undefined)?.times ?? 0
  }
  size(): { pages: number; bytes: number; mostBytes: number } { return { pages: Number((this.#db.prepare('SELECT count(*) AS n FROM kept WHERE kind = \'page\'').get() as { n: number }).n), bytes: this.#bytes, mostBytes: this.#most } }
  /** The counts of today stay: the services counted too. */
  empty(): void { this.#aside.clear(); this.#asideBytes = 0; this.#db.exec('DELETE FROM kept; VACUUM; PRAGMA wal_checkpoint(TRUNCATE);'); this.#bytes = 0 }
  close(): void { this.#aside.clear(); this.#db.close() }
}
