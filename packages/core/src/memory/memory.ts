import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { FACT_LENGTH, type Fact } from '@app/shared'
import { hideKeys } from '../mix/keys.ts'
import { fold } from '../sessions/search.ts'
import { alike, frame, same, wordsOf } from './words.ts'

/** So many it holds. Far more than anybody reads through. */
const MOST = 500
/** A message brings back at most so many that were left out before. */
const BACK = 5
/** So long something forgotten by hand can be brought back. */
const REGRET_MS = 60_000
/** Stands in the place of a fact: there were more than fit. */
const MORE = 0
/** Stands before the id of a call in `told` and in `seen`. */
export const CALL = 'call '

interface Row { id: number; text: string; folder: string | null; state: Fact['state']; insteadOf: number | null; by: Fact['by']; sessionId: string | null; away: number; at: string; /** null: shared. */ bot: string | null }
/** Who gets to read. `reaches`: what it reads can leave this computer. */
export interface Reader { folder: string | null; reaches: boolean; /** It has the tool that writes things down. */ writes?: boolean; /** The bot with a memory of its own. Missing: the shared one. */ bot?: string | null }
interface MemoryOptions {
  db: DatabaseSync
  onChange(all: Fact[]): void
  /** The name of a chat, or null when it is gone. */
  title(sessionId: string): string | null
  /** The user works mostly with a model that runs elsewhere, so what they write down by hand is meant for it too. */
  awayByHand(): boolean
  /** Models elsewhere get everything. */
  allAway(): boolean
}

/** Said in a sentence, a password has no look of its own that `hideKeys` could go by. */
const PASSWORD = /(?<!\p{L})(?:pass(?:word|code|phrase|wort)|kennwort|mot de passe|contraseña|pin(?: code)?)(?!\p{L})(?:\s+(?:for|of|to|at|für|von|pour|de|para)\s+\S+(?:\s+\S+){0,3}?)?\s*(?:\s(?:is|are|ist|lautet|est|es)|:|=)\s*\S/iu
/** Between 13 and 19 digits whose last one checks the others, as on every payment card. */
function hasCard(text: string): boolean {
  return (text.match(/\d(?:[ -]?\d){12,18}/g) ?? []).some((m) => [...m.replace(/\D/g, '')].reverse().reduce((n, c, i) => { const d = Number(c) * (i % 2 ? 2 : 1); return n + (d > 9 ? d - 9 : d) }, 0) % 10 === 0)
}
/** One line, without the signs that would make it look like something else. */
const tidy = (text: string): string => text.replace(/[\r\n\t]+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/ {2,}/g, ' ').trim()
/** With or without a full stop it is the same sentence. */
const bare = (text: string): string => fold(text).replace(/[\s.!。]+$/u, '')
const place = (folder: string): string => { const p = path.resolve(folder); return process.platform === 'win32' ? p.toLowerCase() : p }
const within = (folder: string, root: string): boolean => { const a = place(folder), b = place(root); return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep) }

/**
 * What the AI knows in every chat: short sentences about the user and their projects.
 *
 * They reach a model next to a message of the user, never in the instructions, so an engine keeps what it has read. Which ones stand next to which
 * message is kept in `told`, by number only. So the same conversation reads the same the next time, and what is forgotten is gone everywhere.
 */
export class Memory {
  #o: MemoryOptions
  #all = new Map<number, Row>()
  /** What a chat had read of something it just forgot or replaced. Only in memory, and only so its engine doesn't have to read the whole chat again at once: until the end of the answer, and for what was replaced until the chat is summed up. */
  #was = new Map<string, Map<number, { r: Row; long: boolean }>>()

  /** Forgotten a moment ago, for a click on the wrong line. Never on the disk. */
  #just = new Map<number, Row>()

  constructor(options: MemoryOptions) {
    this.#o = options
    options.db.exec(`CREATE TABLE IF NOT EXISTS facts (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, folder TEXT, state TEXT NOT NULL, insteadOf INTEGER, by TEXT NOT NULL, sessionId TEXT, away INTEGER NOT NULL, at TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS told (sessionId TEXT NOT NULL, place TEXT NOT NULL, fact INTEGER NOT NULL, PRIMARY KEY (sessionId, place, fact)) STRICT`)
    // Older data has no such column.
    if (!options.db.prepare('PRAGMA table_info(facts)').all().some((c) => c.name === 'bot')) options.db.exec('ALTER TABLE facts ADD COLUMN bot TEXT')
    for (const r of options.db.prepare('SELECT * FROM facts ORDER BY id').all() as unknown as Row[]) this.#all.set(r.id, r)
  }

  #fact(r: Row): Fact {
    const title = r.sessionId ? this.#o.title(r.sessionId) : null
    return { id: r.id, text: r.text, folder: r.folder, state: r.state, ...(r.insteadOf !== null && this.#all.has(r.insteadOf) ? { insteadOf: r.insteadOf } : {}), by: r.by, ...(r.bot ? { bot: r.bot } : {}), from: title === null ? null : { id: r.sessionId!, title }, away: !!r.away, at: r.at }
  }
  #row(id: number): Row { const r = this.#all.get(id); if (!r) throw new Error('This is no longer in the memory.'); return r }
  #save(r: Row): Fact {
    this.#o.db.prepare('UPDATE facts SET text = ?, folder = ?, state = ?, insteadOf = ?, away = ?, at = ? WHERE id = ?').run(r.text, r.folder, r.state, r.insteadOf, r.away, r.at, r.id)
    this.#all.set(r.id, r)
    this.#o.onChange(this.list())
    return this.#fact(r)
  }
  #text(text: string): string {
    const t = tidy(text)
    if (!t) throw new Error('Write a sentence first.')
    if (t.length > FACT_LENGTH) throw new Error(`This is too long for the memory. One short sentence for each thing, ${FACT_LENGTH} letters at most.`)
    if (hideKeys(t) !== t || PASSWORD.test(t) || hasCard(t)) throw new Error('This looks like a password, a key or a card number. Those don\'t belong in the memory.')
    return t
  }

  list(): Fact[] { return [...this.#all.values()].toSorted((a, b) => b.at.localeCompare(a.at) || b.id - a.id).map((r) => this.#fact(r)) }
  count(folder: string | null, bot: string | null = null): { user: number; project: number } {
    const kept = [...this.#all.values()].filter((r) => r.state === 'kept' && r.bot === bot)
    return { user: kept.filter((r) => !r.folder).length, project: kept.filter((r) => r.folder && folder && within(folder, r.folder)).length }
  }

  /** Writes something down. `known` is the entry that already says it. */
  write(f: { text: string; folder?: string | null; state?: Fact['state']; by?: Fact['by']; sessionId?: string | null; away?: boolean; insteadOf?: number; bot?: string | null }): { fact: Fact; known: boolean; close: Fact[] } {
    if (f.insteadOf !== undefined && f.sessionId && f.state !== 'offered') this.#stay(f.sessionId, [f.insteadOf], true)
    const text = this.#text(f.text), folder = f.folder ? path.resolve(f.folder) : null, state = f.state ?? 'kept', away = f.away ?? this.#o.awayByHand(), bot = f.bot ?? null
    const near = [...this.#all.values()].filter((r) => r.bot === bot && r.id !== f.insteadOf && (!r.folder || !folder || place(r.folder) === place(folder))), twin = near.find((r) => bare(r.text) === bare(text) && (r.folder === null) === (folder === null))
    if (twin) {
      // Told to a model elsewhere, it is known there. Written again by hand it isn't, and a phone without its owner could do that.
      const kept = twin.state === 'kept' || state === 'kept' ? 'kept' : 'offered', told = !!twin.away || (away && f.by === 'ai')
      if (f.insteadOf !== undefined && state === 'kept') this.#drop([f.insteadOf])
      return { fact: kept !== twin.state || told !== !!twin.away ? this.#save({ ...twin, state: kept, insteadOf: null, away: told ? 1 : 0 }) : this.#fact(twin), known: true, close: [] }
    }
    if (this.#all.size - (f.insteadOf !== undefined && state === 'kept' ? 1 : 0) >= MOST) throw new Error(`The memory is full: it holds ${MOST} entries. Something has to go first.`)
    const at = new Date().toISOString()
    // A new number for each, so nothing that was forgotten can come back under an old one.
    const id = Number(this.#o.db.prepare('INSERT INTO facts (text, folder, state, insteadOf, by, sessionId, away, at, bot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(text, folder, state, state === 'offered' ? f.insteadOf ?? null : null, f.by ?? 'user', f.sessionId ?? null, away ? 1 : 0, at, bot).lastInsertRowid)
    const r: Row = { id, text, folder, state, insteadOf: state === 'offered' ? f.insteadOf ?? null : null, by: f.by ?? 'user', sessionId: f.sessionId ?? null, away: away ? 1 : 0, at, bot }
    this.#all.set(id, r)
    if (state === 'kept' && f.insteadOf !== undefined) this.#drop([f.insteadOf])
    this.#o.onChange(this.list())
    return { fact: this.#fact(r), known: false, close: near.filter((x) => x.state === 'kept' && alike(x.text, text) >= 0.3).slice(0, 3).map((x) => this.#fact(x)) }
  }
  change(id: number, to: { text?: string; folder?: string | null; away?: boolean }): Fact {
    const r = this.#row(id)
    this.#clean([id])
    return this.#save({ ...r, ...(to.text === undefined ? {} : { text: this.#text(to.text) }), ...(to.folder === undefined ? {} : { folder: to.folder ? path.resolve(to.folder) : null }), ...(to.away === undefined ? {} : { away: to.away ? 1 : 0 }) })
  }
  keep(id: number): Fact {
    const r = this.#row(id)
    if (r.state === 'kept') return this.#fact(r)
    if (r.insteadOf !== null) this.#clean([r.insteadOf])
    // The new one is written first. If that fails, the old one is still there.
    const fact = this.#save({ ...r, state: 'kept', insteadOf: null, at: new Date().toISOString() })
    if (r.insteadOf !== null && this.#drop([r.insteadOf])) this.#o.onChange(this.list())
    return fact
  }
  /** Gone for good, in all chats at once. With `sessionId` that one may finish with what it has read. */
  forget(ids: number[], sessionId?: string): void {
    if (sessionId) this.#stay(sessionId, ids, false)
    else {
      this.#clean(ids)
      for (const id of ids) { const r = this.#all.get(id); if (r) this.#just.set(id, r) }
      setTimeout(() => { for (const id of ids) this.#just.delete(id) }, REGRET_MS).unref()
    }
    if (this.#drop(ids)) this.#o.onChange(this.list())
  }
  /** Brings back what was forgotten by hand a moment ago, as it was. */
  back(ids: number[]): void {
    const rows = ids.flatMap((id) => { const r = this.#just.get(id); return r ? [r] : [] })
    if (!rows.length) throw new Error('This was forgotten too long ago to bring it back.')
    if (this.#all.size + rows.length > MOST) throw new Error(`The memory is full: it holds ${MOST} entries. Something has to go first.`)
    for (const r of rows) {
      this.#o.db.prepare('INSERT INTO facts (id, text, folder, state, insteadOf, by, sessionId, away, at, bot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(r.id, r.text, r.folder, r.state, r.insteadOf, r.by, r.sessionId, r.away, r.at, r.bot)
      this.#all.set(r.id, r)
      this.#just.delete(r.id)
    }
    this.#o.onChange(this.list())
  }
  /** A bot is gone, and with it what only it knew. */
  leaveBot(bot: string): void { const ids = [...this.#all.values()].filter((r) => r.bot === bot).map((r) => r.id); this.#clean(ids); if (this.#drop(ids)) this.#o.onChange(this.list()) }
  #drop(ids: number[]): boolean {
    let any = false
    for (const id of ids) {
      if (!this.#all.delete(id)) continue
      any = true
      this.#o.db.prepare('DELETE FROM facts WHERE id = ?').run(id)
      this.#o.db.prepare('UPDATE facts SET insteadOf = NULL WHERE insteadOf = ?').run(id)
      for (const [k, r] of this.#all) if (r.insteadOf === id) this.#all.set(k, { ...r, insteadOf: null })
    }
    return any
  }
  #stay(sessionId: string, ids: number[], long: boolean): void {
    const was = this.#was.get(sessionId) ?? new Map<number, { r: Row; long: boolean }>()
    for (const id of ids) { const r = this.#all.get(id); if (r) was.set(id, { r, long }) }
    this.#was.set(sessionId, was)
  }
  #clean(ids: number[]): void { for (const was of this.#was.values()) for (const id of ids) was.delete(id) }

  /** What this reader may know. */
  #open(r: Row, to: Reader): boolean { return r.state === 'kept' && r.bot === (to.bot ?? null) && (!r.folder || (!!to.folder && within(to.folder, r.folder))) && (!to.reaches || !!r.away || this.#o.allAway()) }
  get(id: number, to: Reader): Fact | undefined { const r = this.#all.get(id); return r && this.#open(r, to) ? this.#fact(r) : undefined }
  /** Those that hold all of these words. */
  find(text: string, to: Reader): Fact[] {
    const wanted = wordsOf(text).map((w) => w.is)
    return wanted.length ? [...this.#all.values()].filter((r) => { const has = wordsOf(r.text); return this.#open(r, to) && wanted.every((w) => has.some((h) => same(h.is, w))) }).slice(0, 20).map((r) => this.#fact(r)) : []
  }

  /**
   * Decides what stands next to this message, from what isn't in sight yet. `seen` holds the messages and calls the model still has before it.
   * When everything has room it gets everything. Otherwise what fits the message best, then the newest, and later what a message brings up.
   */
  tell(sessionId: string, message: string, o: { to: Reader; seen: ReadonlySet<string>; words: string; /** Letters. */ room: number; /** The older part was just summed up, so it is all read again anyway. */ anew: boolean }): void {
    const was = this.#was.get(sessionId)
    if (o.anew) this.#was.delete(sessionId)
    else for (const [id, w] of was ?? []) if (!w.long) was!.delete(id)
    const rows = this.#o.db.prepare('SELECT place, fact FROM told WHERE sessionId = ?').all(sessionId) as { place: string; fact: number }[], sight = rows.filter((r) => o.seen.has(r.place)), known = new Set(sight.map((r) => r.fact)), first = !sight.some((r) => !r.place.startsWith(CALL))
    const may = [...this.#all.values()].filter((r) => this.#open(r, o.to))
    // What a newer one replaces isn't told any more. It stays in the memory, and what the user wrote themself is always told.
    const newest = new Map<string, Row>(), at = (r: Row): string | null => { const f = frame(r.text); return f === null ? null : `${r.folder ?? ''}\n${f}` }
    for (const r of may) { const k = at(r), had = k === null ? undefined : newest.get(k); if (k !== null && (!had || had.at < r.at || (had.at === r.at && had.id < r.id))) newest.set(k, r) }
    const open = may.filter((r) => { const k = at(r); return r.by === 'user' || k === null || newest.get(k) === r }), missing = open.filter((r) => !known.has(r.id))
    if (!missing.length) return
    const long = (all: Row[]): number => all.reduce((n, r) => n + r.text.length + 8, 0)
    let give = missing
    if (long(open) > o.room) {
      const asked = [...new Set(wordsOf(o.words).map((w) => w.is))], of = new Map(open.map((r) => [r.id, [...new Set(wordsOf(r.text).map((w) => w.is))]]))
      const rare = asked.map((w) => { const n = [...of.values()].filter((l) => l.some((x) => same(x, w))).length; return { w, worth: n ? Math.log(1 + open.length / n) : 0 } })
      const worth = (r: Row): number => rare.reduce((n, { w, worth }) => (worth && of.get(r.id)!.some((x) => same(x, w)) ? n + worth : n), 0)
      const best = missing.map((r) => ({ r, n: worth(r) })).toSorted((a, b) => b.n - a.n || Number(b.r.by === 'user') - Number(a.r.by === 'user') || b.r.at.localeCompare(a.r.at) || b.r.id - a.r.id)
      if (!first) give = best.filter((x) => x.n > 0).slice(0, BACK).map((x) => x.r)
      else {
        give = []
        for (const { r } of best) { if (long(give) + r.text.length + 8 > o.room) break; give.push(r) }
        give.sort((a, b) => a.id - b.id)
      }
    }
    const put = this.#o.db.prepare('INSERT OR IGNORE INTO told VALUES (?, ?, ?)')
    for (const r of give) put.run(sessionId, message, r.id)
    if (give.length && give.length < missing.length && !known.has(MORE)) put.run(sessionId, message, MORE)
  }
  /** The chat wrote this down itself, in this call. As long as the call is in sight, nobody has to tell it. */
  own(sessionId: string, callId: string, id: number): void { this.#o.db.prepare('INSERT OR IGNORE INTO told VALUES (?, ?, ?)').run(sessionId, CALL + callId, id) }
  /** The words next to this message, always the same as long as nothing in them is forgotten or changed. */
  words(sessionId: string, message: string, to: Reader): string | null {
    const rows = (this.#o.db.prepare('SELECT fact FROM told WHERE sessionId = ? AND place = ? ORDER BY rowid').all(sessionId, message) as { fact: number }[]).map((r) => r.fact), was = this.#was.get(sessionId)
    const all = rows.flatMap((id) => { const r = was?.get(id)?.r ?? this.#all.get(id); return r && this.#open(r, to) ? [r] : [] })
    if (!all.length) return null
    const lines = (some: Row[]): string => some.map((r) => `- [${r.id}] ${r.text}`).join('\n'), user = all.filter((r) => !r.folder), project = all.filter((r) => r.folder)
    return `(From your memory of other chats. I am not saying this now: use it where it helps, and don't bring it up by itself. What I say now counts more${to.writes ? ': when it shows that an entry is no longer true, call remember with the new sentence and that number as instead_of' : ''}.${user.length ? `\nAbout me:\n${lines(user)}` : ''}${project.length ? `\nAbout this project:\n${lines(project)}` : ''}${rows.includes(MORE) ? '\nYou keep more than stands here. Look for it with old_chats and a few words when you need it.' : ''})\n`
  }
  /** The chat is gone. What it wrote down stays, until the user forgets it. */
  leave(sessionId: string): void {
    this.#was.delete(sessionId)
    this.#o.db.prepare('DELETE FROM told WHERE sessionId = ?').run(sessionId)
    if ([...this.#all.values()].some((r) => r.sessionId === sessionId)) this.#o.onChange(this.list())
  }
}
