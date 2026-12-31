import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { KEPT_LIMITS, type KeptApp } from '@app/shared'

/** One thing the AI wrote into a program, with what stood there before. */
interface KeptWrite { id: string; at: string; sessionId: string; name: string; key: string; was: string | null; now: string; back: boolean }

interface Row { id: string; name: string; at: string; opened: string | null; session: string | null; body: string; memory: string }
/** The small programs the user keeps, each with the page itself and what it remembers. */
export class KeptApps {
  #db: DatabaseSync
  #onChange: (all: KeptApp[]) => void
  constructor(o: { db: DatabaseSync; onChange: (all: KeptApp[]) => void }) {
    this.#db = o.db; this.#onChange = o.onChange
    o.db.exec("CREATE TABLE IF NOT EXISTS kept_programs (id TEXT PRIMARY KEY, name TEXT NOT NULL, at TEXT NOT NULL, opened TEXT, session TEXT, body TEXT NOT NULL, memory TEXT NOT NULL DEFAULT '{}', made TEXT) STRICT")
    o.db.exec('CREATE TABLE IF NOT EXISTS kept_writes (id TEXT PRIMARY KEY, program TEXT NOT NULL, value TEXT NOT NULL) STRICT')
    if (!o.db.prepare('PRAGMA table_info(kept_programs)').all().some((c) => c.name === 'made')) o.db.exec('ALTER TABLE kept_programs ADD COLUMN made TEXT')
  }
  #row(id: string): Row { const r = this.#db.prepare('SELECT * FROM kept_programs WHERE id = ?').get(id) as unknown as Row | undefined; if (!r) throw new Error('This is no longer there.'); return r }
  #shown = (r: Omit<Row, 'body' | 'memory'>): KeptApp => ({ id: r.id, name: r.name, at: r.at, ...(r.opened ? { opened: r.opened } : {}), ...(r.session ? { sessionId: r.session } : {}) })
  list(): KeptApp[] { return (this.#db.prepare('SELECT id, name, at, opened, session FROM kept_programs ORDER BY COALESCE(opened, at) DESC').all() as unknown as Row[]).map(this.#shown) }
  /** `made` is what it is in its chat, over all its versions. Two pages without a title are called the same and are still two. */
  add(sessionId: string, made: string, name: string, body: string, named = false): KeptApp {
    const old = this.#db.prepare('SELECT id, name FROM kept_programs WHERE session = ? AND made = ?').get(sessionId, made) as { id: string; name: string } | undefined, id = old?.id ?? randomUUID()
    // The name the user gave it before stays.
    if (old) this.#db.prepare('UPDATE kept_programs SET body = ?, at = ?, name = ? WHERE id = ?').run(body, new Date().toISOString(), named ? clean(name) : old.name, id)
    else {
      if (this.list().length >= KEPT_LIMITS.most) throw new Error(`There is room for ${KEPT_LIMITS.most} of them. Remove one first.`)
      this.#db.prepare('INSERT INTO kept_programs (id, name, at, session, body, made) VALUES (?, ?, ?, ?, ?, ?)').run(id, clean(name), new Date().toISOString(), sessionId, body, made)
    }
    return this.#told(id)
  }
  /** All of them with what is in them, for a file with everything. */
  whole(): { name: string; body: string; memory: Record<string, string> }[] { return (this.#db.prepare('SELECT name, body, memory FROM kept_programs ORDER BY at').all() as unknown as Row[]).map((r) => { let memory: Record<string, string> = {}; try { memory = JSON.parse(r.memory) as Record<string, string> } catch { /* it begins empty */ } return { name: r.name, body: r.body, memory } }) }
  /** One out of such a file. It belongs to no chat, and it runs only once the user opens it. */
  bring(name: string, body: string, memory: Record<string, string>): KeptApp {
    if (this.list().length >= KEPT_LIMITS.most) throw new Error(`There is room for ${KEPT_LIMITS.most} of them. Remove one first.`)
    const id = randomUUID()
    this.#db.prepare('INSERT INTO kept_programs (id, name, at, body, memory) VALUES (?, ?, ?, ?, ?)').run(id, clean(name), new Date().toISOString(), body, JSON.stringify(memory))
    return this.#told(id)
  }
  open(id: string): { body: string; memory: Record<string, string>; keep: (all: Record<string, string>) => void } {
    const r = this.#row(id)
    this.#db.prepare('UPDATE kept_programs SET opened = ? WHERE id = ?').run(new Date().toISOString(), id); this.#told(id)
    const memory = held(r.memory)
    let seen = memory
    // Only what the page itself changed since it last wrote goes in, so that an open page does not take back what was written or cleared meanwhile.
    return { body: r.body, memory, keep: (all) => {
      // One that was removed while it is open stays removed: nothing matches then.
      const now = this.#db.prepare('SELECT memory FROM kept_programs WHERE id = ?').get(id) as { memory: string } | undefined
      if (!now) return
      const next = new Map(Object.entries(held(now.memory)))
      for (const [k, v] of Object.entries(all)) if (seen[k] !== v) next.set(k, v)
      for (const k of Object.keys(seen)) if (!Object.hasOwn(all, k)) next.delete(k)
      seen = all
      this.#db.prepare('UPDATE kept_programs SET memory = ? WHERE id = ?').run(JSON.stringify(Object.fromEntries(next)), id)
    } }
  }
  data(id: string): Record<string, string> { return held(this.#row(id).memory) }
  /** What stood there before goes too, as it is the same words. */
  clear(id: string): void { this.#row(id); this.#db.prepare("UPDATE kept_programs SET memory = '{}' WHERE id = ?").run(id); this.#db.prepare('DELETE FROM kept_writes WHERE program = ?').run(id) }
  /** A chat is deleted: nobody can take back any more what was written from it. What the program holds is the user's and stays. */
  forget(sessionId: string): void { this.#db.prepare("DELETE FROM kept_writes WHERE json_extract(value, '$.sessionId') = ?").run(sessionId) }
  #set(id: string, key: string, value: string | null): void {
    const all = new Map(Object.entries(this.data(id)))
    if (value === null) all.delete(key); else all.set(key, value)
    let size = 0
    for (const [k, v] of all) size += k.length + v.length
    if (value !== null && size > KEPT_LIMITS.memory / 2) throw new Error('There is no more room in this program.')
    this.#db.prepare('UPDATE kept_programs SET memory = ? WHERE id = ?').run(JSON.stringify(Object.fromEntries(all)), id)
  }
  /** As the AI writes: it is noted, so that it can be taken back. `value` is JSON, as app.save makes it. */
  write(sessionId: string, callId: string, id: string, key: string, value: string): string {
    const was = Object.entries(this.data(id)).find(([k]) => k === key)?.[1] ?? null, name = this.#row(id).name
    this.#set(id, key, value)
    const w: KeptWrite = { id: callId, at: new Date().toISOString(), sessionId, name, key, was, now: value, back: false }
    this.#db.prepare('INSERT OR REPLACE INTO kept_writes VALUES (?, ?, ?)').run(`${sessionId}:${callId}`, id, JSON.stringify(w))
    return name
  }
  writes(sessionId?: string): (KeptWrite & { write: string })[] {
    return (this.#db.prepare("SELECT id, value FROM kept_writes WHERE ?1 IS NULL OR json_extract(value, '$.sessionId') = ?1 ORDER BY rowid DESC LIMIT 200").all(sessionId ?? null) as { id: string; value: string }[]).map((r) => ({ ...JSON.parse(r.value) as KeptWrite, write: r.id }))
  }
  writeBack(write: string): void {
    const r = this.#db.prepare('SELECT program, value FROM kept_writes WHERE id = ?').get(write) as { program: string; value: string } | undefined
    if (!r) throw new Error('It is not there any more.')
    const w = JSON.parse(r.value) as KeptWrite
    if (w.back) throw new Error('This was taken back already.')
    if ((this.data(r.program)[w.key] ?? null) !== w.now) throw new Error('It was changed again since. It stays as it is.')
    this.#set(r.program, w.key, w.was)
    this.#db.prepare('UPDATE kept_writes SET value = ? WHERE id = ?').run(JSON.stringify({ ...w, back: true }), write)
  }
  rename(id: string, name: string): KeptApp { this.#row(id); this.#db.prepare('UPDATE kept_programs SET name = ? WHERE id = ?').run(clean(name), id); return this.#told(id) }
  remove(id: string): void { this.#row(id); this.#db.prepare('DELETE FROM kept_programs WHERE id = ?').run(id); this.#db.prepare('DELETE FROM kept_writes WHERE program = ?').run(id); this.#onChange(this.list()) }
  #told(id: string): KeptApp { this.#onChange(this.list()); return this.#shown(this.#row(id)) }
}
const held = (memory: string): Record<string, string> => { try { return JSON.parse(memory) as Record<string, string> } catch { return {} } }
const clean = (name: string): string => { const n = name.replace(/\s+/g, ' ').trim().slice(0, KEPT_LIMITS.name); if (!n) throw new Error('It needs a name.'); return n }
