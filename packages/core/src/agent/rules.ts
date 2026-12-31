import type { DatabaseSync } from 'node:sqlite'

/** Stands in the place of a folder for sites and programs, which belong to no folder. */
export const COMPUTER = '@computer'

/** What the user allowed for good, per folder. */
export class Rules {
  #db: DatabaseSync
  constructor(db: DatabaseSync) {
    this.#db = db
    db.exec('CREATE TABLE IF NOT EXISTS allowed (folder TEXT NOT NULL, key TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (folder, key)) STRICT')
  }
  of(folder: string): Set<string> { return new Set(this.#db.prepare('SELECT key FROM allowed WHERE folder = ?').all(folder).map((r) => r.key as string)) }
  add(folder: string, keys: string[]): void { for (const key of keys) this.#db.prepare('INSERT OR IGNORE INTO allowed VALUES (?, ?, ?)').run(folder, key, new Date().toISOString()) }
  list(): { folder: string; key: string }[] { return this.#db.prepare('SELECT folder, key FROM allowed ORDER BY folder, key').all().map((r) => ({ folder: r.folder as string, key: r.key as string })) }
  forget(folder: string, key: string): void { this.#db.prepare('DELETE FROM allowed WHERE folder = ? AND key = ?').run(folder, key) }
}
