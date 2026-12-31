import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, copyFileSync, createReadStream, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { FILE_LIMITS, type ChatFile, type Offer } from '@app/shared'
import { sizeOf } from '../control/files.ts'
import type { Picture } from '../control/types.ts'
import { ensure } from '../util/paths.ts'
import { message } from '../util/text.ts'
import { isUnkept } from '../util/unkept.ts'
import { endingOf, known, Unfit, type Known } from './kinds.ts'
import type { Doc } from './office.ts'
import { partsOf, textLength, type Part } from './parts.ts'
import { readIn } from './read.ts'

/** What is on its way or lies ready without being sent, all sessions together. */
const MOST_WAITING = { files: 60, bytes: 1.5e9 }
const FORGET_MS = 2 * 86_400_000
/** So many pages of a scan go along with the message. The model asks for the others. */
export const SCAN_PAGES = 4
type State = /** Pieces are arriving. */ 'coming' | /** Checked and read, not sent. */ 'here' | /** Part of a message that waits for its turn. */ 'waits' | 'sent'
interface Row { id: string; session: string; name: string; bytes: number; sha: string; state: State; small_of: string | null; info: string | null; offered: number; at: string }

/** A file of a folder, read. `picture`: what there is to see, for pictures and scans. */
export interface Outside extends Known { parts: Part[]; pages?: number; eyes?: true; note?: string; picture?: Picture | null; why?: string }

/** The files of the chats. Each has a folder of its own, named by a number the app made, so no name from outside ever leads anywhere. */
export class Files {
  #db: DatabaseSync
  #root: string
  #opened: string
  #reader: string | undefined
  /** The newest documents read from folders, by their content. */
  #outside = new Map<string, Pick<Outside, 'parts' | 'pages' | 'eyes' | 'note'>>()
  #onOffers: (all: Offer[]) => void
  #onGone: (id: string) => void
  #ending = new Map<string, Promise<ChatFile>>()
  #parts = new Map<string, Part[]>()
  constructor(o: { db: DatabaseSync; folder: string; reader?: string; onOffers?: (all: Offer[]) => void; /** A file is removed, for whoever keeps something about it. */ onGone?: (id: string) => void; now?: () => number }) {
    this.#db = o.db; this.#reader = o.reader; this.#onOffers = o.onOffers ?? (() => {}); this.#onGone = o.onGone ?? (() => {})
    this.#root = path.join(o.folder, 'files'); this.#opened = path.join(o.folder, 'opened')
    o.db.exec('CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, session TEXT NOT NULL, name TEXT NOT NULL, bytes INTEGER NOT NULL, sha TEXT NOT NULL, state TEXT NOT NULL, small_of TEXT, info TEXT, offered INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL) STRICT; CREATE INDEX IF NOT EXISTS files_session ON files(session)')
    // What nobody sent is cleared away after two days, and so is what a power cut left without an entry.
    for (const r of this.#rows("state IN ('coming', 'here') AND at < ?", new Date((o.now ?? Date.now)() - FORGET_MS).toISOString())) this.#remove(r.id)
    for (const r of this.#rows("state = 'waits' AND at < ?", new Date((o.now ?? Date.now)() - 50 * FORGET_MS).toISOString())) this.#remove(r.id)
    let there: string[] = []
    try { there = readdirSync(this.#root) } catch { /* no files yet */ }
    for (const d of there) if (!this.#row(d)) try { rmSync(path.join(this.#root, d), { recursive: true, force: true }) } catch { /* still open somewhere, so next time */ }
    try { rmSync(this.#opened, { recursive: true, force: true }) } catch { /* a program still has one open */ }
  }

  #rows(where: string, ...values: (string | number)[]): Row[] { return this.#db.prepare(`SELECT * FROM files WHERE ${where} ORDER BY rowid`).all(...values) as unknown as Row[] }
  #row(id: string): Row | undefined { return this.#rows('id = ?', id)[0] }
  #find(id: string): Row { const r = this.#row(id); if (!r) throw new Error('This file is no longer there.'); return r }
  #at(id: string, ...more: string[]): string { return path.join(this.#root, id, ...more) }
  #info(r: Row): ChatFile { if (!r.info) throw new Error('This file has not arrived completely.'); return JSON.parse(r.info) as ChatFile }
  #content(r: Row): string { return this.#at(r.id, 'file', this.#info(r).name) }
  #remove(id: string): void {
    for (const s of this.#rows('small_of = ?', id)) this.#remove(s.id)
    this.#db.prepare('DELETE FROM files WHERE id = ?').run(id)
    this.#parts.delete(id)
    this.#onGone(id)
    // A program still has it open. It has no entry any more, so the next start clears it away, and the rest of the chat goes now.
    try { rmSync(this.#at(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch (e) { console.error('files:', e instanceof Error ? e.message : e) }
  }

  // Sending, in pieces

  begin(i: { sessionId: string; name: string; bytes: number; sha256: string; smallOf?: string }): { id: string; have: number; file: ChatFile | null } {
    if (i.bytes > FILE_LIMITS.bytes) throw new Error(`This file is too large. ${Math.round(FILE_LIMITS.bytes / 2 ** 20)} MB is the most.`)
    if (i.bytes < 1) throw new Error('This file is empty.')
    if (i.smallOf) {
      const of = this.#find(i.smallOf)
      if (of.session !== i.sessionId || of.state !== 'here' || this.#info(of).kind !== 'picture') throw new Error('This belongs to no picture that waits here.')
      if (i.bytes > FILE_LIMITS.smallBytes) throw new Error('The smaller copy of this picture is still too large.')
    }
    const old = this.#rows("session = ? AND sha = ? AND bytes = ? AND name = ? AND small_of IS ? AND state IN ('coming', 'here')".replace('IS ?', i.smallOf ? '= ?' : "IS NULL AND '' = ?"), i.sessionId, i.sha256, i.bytes, i.name, i.smallOf ?? '')[0]
    if (old?.state === 'here') return { id: old.id, have: old.bytes, file: this.#info(old) }
    if (old) return { id: old.id, have: this.#have(old.id), file: null }
    const waiting = this.#rows("state IN ('coming', 'here', 'waits') AND at < '9'")
    if (waiting.length >= MOST_WAITING.files || waiting.reduce((n, r) => n + r.bytes, i.bytes) > MOST_WAITING.bytes) throw new Error('Too many files wait already. Send or remove some first.')
    const id = randomUUID()
    ensure(this.#at(id))
    writeFileSync(this.#at(id, 'part'), '', { mode: 0o600 })
    this.#db.prepare("INSERT INTO files (id, session, name, bytes, sha, state, small_of, at) VALUES (?, ?, ?, ?, ?, 'coming', ?, ?)").run(id, i.sessionId, i.name, i.bytes, i.sha256, i.smallOf ?? null, new Date().toISOString())
    return { id, have: 0, file: null }
  }
  #have(id: string): number { try { return statSync(this.#at(id, 'part')).size } catch { return 0 } }
  piece(id: string, at: number, data: string): { have: number } {
    const r = this.#find(id)
    if (r.state !== 'coming' || this.#ending.has(id)) return { have: r.bytes }
    const have = this.#have(id), b = Buffer.from(data, 'base64')
    // After a break the same piece may come twice. A gap can't be filled later, so the other side begins again from what is here.
    if (at !== have) return { have }
    if (have + b.length > r.bytes) throw new Error('This is more than the file should have.')
    appendFileSync(this.#at(id, 'part'), b)
    return { have: have + b.length }
  }
  end(id: string): Promise<ChatFile> {
    const running = this.#ending.get(id)
    if (running) return running
    const run = this.#end(this.#find(id)).finally(() => this.#ending.delete(id))
    this.#ending.set(id, run)
    return run
  }
  async #end(r: Row): Promise<ChatFile> {
    if (r.state !== 'coming') return this.#info(r)
    const part = this.#at(r.id, 'part')
    if (this.#have(r.id) !== r.bytes) throw new Error('This file has not arrived completely.')
    try {
      const hash = createHash('sha256')
      for await (const piece of createReadStream(part)) hash.update(piece as Buffer)
      if (hash.digest('hex') !== r.sha) throw new Error('This file changed on the way. Send it again.')
      if (r.small_of) return this.#small(r, part)
      return await this.#take(r, part, 'user', 'here')
    } catch (e) { this.#remove(r.id); throw e }
  }
  /** The copy that models see. Its size is checked here, because the other side may be anything. */
  #small(r: Row, part: string): ChatFile {
    const data = readFileSync(part), size = sizeOf(data), of = this.#find(r.small_of!), { kind, type } = known('x', data)
    if (kind !== 'picture' || !/^image\/(jpeg|png)$/.test(type) || !size || Math.max(size.width, size.height) > FILE_LIMITS.longestSide) throw new Error('This is not a small copy of a picture.')
    writeFileSync(this.#at(of.id, 'small'), data, { mode: 0o600 })
    this.#remove(r.id)
    const info = this.#info(of)
    delete info.note
    this.#set(of.id, 'here', info)
    return info
  }
  #set(id: string, state: State, info: ChatFile): void { this.#db.prepare('UPDATE files SET state = ?, info = ?, name = ? WHERE id = ?').run(state, JSON.stringify(info), info.name, id) }

  /** Finds out what it is, reads it, and gives it its place. */
  async #take(r: Row, part: string, from: ChatFile['from'], state: State, opens?: boolean): Promise<ChatFile> {
    const data = readFileSync(part), is = known(r.name, data, from === 'ai')
    const info: ChatFile = { id: r.id, ...is, ...(opens ? { opens } : {}), bytes: r.bytes, sha256: r.sha, from }
    if (is.kind === 'picture') {
      info.eyes = true
      const size = sizeOf(data)
      if (/^image\/(jpeg|png)$/.test(is.type) && data.length <= FILE_LIMITS.smallBytes && size && Math.max(size.width, size.height) <= FILE_LIMITS.longestSide) copyFileSync(part, this.#at(r.id, 'small'))
      else if (from === 'user') info.note = 'There is no small copy of this picture, so models can\'t see it.'
    } else if (is.kind !== 'sound') {
      const { doc } = (await readIn(this.#reader, { do: 'read', kind: is.kind, file: part })) as { doc: Doc & { eyes?: boolean } }
      Object.assign(info, { letters: textLength(doc), ...(doc.pages !== undefined ? { pages: doc.pages } : {}), ...(doc.eyes ? { eyes: true } : {}), ...(doc.note ? { note: doc.note } : {}) })
      // Someone may have deleted the session while it was read.
      this.#find(r.id)
      writeFileSync(this.#at(r.id, 'parts.json'), JSON.stringify(partsOf(doc)), { mode: 0o600 })
    }
    mkdirSync(this.#at(r.id, 'file'), { recursive: true })
    renameSync(part, this.#at(r.id, 'file', info.name))
    this.#set(r.id, state, info)
    return info
  }
  /** A file the AI made or hands out. It goes through the same checks as one from outside. */
  async add(sessionId: string, name: string, data: Buffer, opens?: boolean, /** `here`: only to be saved. No message names it, and it goes after two days. */ state: 'sent' | 'here' = 'sent', /** `user`: it was theirs before, and comes back out of a file. */ by: ChatFile['from'] = 'ai'): Promise<ChatFile> {
    if (data.length > FILE_LIMITS.bytes) throw new Unfit(`This file is larger than ${Math.round(FILE_LIMITS.bytes / 2 ** 20)} MB, so it can't be handed out here.`)
    const id = randomUUID(), sha = createHash('sha256').update(data).digest('hex'), part = this.#at(id, 'part')
    ensure(this.#at(id))
    this.#db.prepare("INSERT INTO files (id, session, name, bytes, sha, state, at) VALUES (?, ?, ?, ?, ?, 'coming', ?)").run(id, sessionId, name, data.length, sha, new Date().toISOString())
    try { writeFileSync(part, data, { mode: 0o600 }); return await this.#take(this.#find(id), part, by, state, opens) } catch (e) { this.#remove(id); throw e }
  }

  // Messages

  /** The files of a message that is about to go. Each has to belong to this session, and to be sent for the first time. `again`: those of messages the user went back from. */
  claim(sessionId: string, ids: string[], again: ReadonlySet<string> = new Set()): ChatFile[] {
    if (ids.length > FILE_LIMITS.perMessage) throw new Error(`A message can hold ${FILE_LIMITS.perMessage} files at most.`)
    return [...new Set(ids)].map((id) => {
      const r = this.#find(id)
      if (r.session !== sessionId || (r.state !== 'here' && r.state !== 'waits' && !(r.state === 'sent' && again.has(id)))) throw new Error('This file can\'t be sent here. Add it again.')
      return this.#info(r)
    })
  }
  mark(ids: string[], state: 'waits' | 'sent'): void { for (const id of ids) this.#db.prepare('UPDATE files SET state = ? WHERE id = ?').run(state, id) }
  drop(id: string): void { const r = this.#row(id); if (!r) return; if (r.state === 'sent') throw new Error('This file is part of a message. It goes when the chat is deleted.'); this.#remove(id) }
  /** A picture the user made and doesn't want any more. No message has it. */
  forgetOne(id: string): void { if (this.#row(id)) this.#remove(id) }
  /** All of it at once, for the app itself. */
  whole(id: string): { file: ChatFile; data: Buffer } { const r = this.#find(id); return { file: this.#info(r), data: readFileSync(this.#content(r)) } }
  /** Kept in view by the user: its time never comes. One in a message stays anyway. */
  hold(id: string, on: boolean): void { this.#db.prepare("UPDATE files SET at = ? WHERE (id = ? OR small_of = ?) AND state = 'here'").run(on ? '9999-01-01T00:00:00.000Z' : new Date().toISOString(), id, id) }
  forget(sessionId: string): void { const all = this.#rows('session = ?', sessionId); for (const r of all) this.#remove(r.id); if (all.some((r) => r.offered)) this.#onOffers(this.offers()) }

  /** The same files for a session that goes on from this one. What is inside never changes, so both can share the place on the disk. The id begins like the old one, because the model calls a file by that beginning. */
  copy(from: ChatFile[], sessionId: string, state: 'here' | 'sent' = 'sent'): Map<string, ChatFile> {
    const out = new Map<string, ChatFile>()
    for (const { id } of from) {
      const r = this.#row(id)
      if (!r?.info || out.has(id)) continue
      const now = id.slice(0, 8) + randomUUID().slice(8), info = { ...this.#info(r), id: now }
      for (const e of readdirSync(this.#at(id), { recursive: true, withFileTypes: true })) if (e.isFile()) {
        const source = path.join(e.parentPath, e.name), to = this.#at(now, path.relative(this.#at(id), source))
        mkdirSync(path.dirname(to), { recursive: true })
        try { linkSync(source, to) } catch { copyFileSync(source, to) }
      }
      this.#db.prepare("INSERT INTO files (id, session, name, bytes, sha, state, info, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(now, sessionId, r.name, r.bytes, r.sha, state, JSON.stringify(info), new Date().toISOString())
      out.set(id, info)
    }
    return out
  }

  // Reading

  /** One piece. The small copy is for showing: it falls back to the whole picture, and of a scan it is the first page. */
  async read(id: string, at: number, small = false): Promise<{ data: string; bytes: number }> {
    const r = this.#find(id), info = this.#info(r)
    let file = this.#content(r)
    if (small && info.kind === 'picture' && existsSync(this.#at(id, 'small'))) file = this.#at(id, 'small')
    if (small && info.kind === 'pdf') { if (!(await this.page(id, 1))) throw new Error('There is no picture of this page.'); file = this.#at(id, 'page-1') }
    const f = await open(file)
    try {
      const b = Buffer.alloc(FILE_LIMITS.piece), { bytesRead } = await f.read(b, 0, b.length, at)
      return { data: b.subarray(0, bytesRead).toString('base64'), bytes: (await f.stat()).size }
    } finally { await f.close() }
  }
  look(id: string): { file: ChatFile; text: string } {
    const file = this.#info(this.#find(id))
    return { file, text: file.kind === 'picture' ? '' : this.parts(id).slice(0, 6).map((p) => p.text).join('\n\n').slice(0, 20_000) }
  }
  parts(id: string): Part[] {
    let p = this.#parts.get(id)
    if (!p) {
      try { p = JSON.parse(readFileSync(this.#at(id, 'parts.json'), 'utf8')) as Part[] } catch { p = [] }
      if (this.#parts.size >= 20) this.#parts.delete(this.#parts.keys().next().value!)
      this.#parts.set(id, p)
    }
    return p
  }
  /** What a model that sees gets to see: the small copy of a picture, or a page of a scan that was taken out before. */
  picture(id: string, page?: number): Picture | null {
    try { const data = readFileSync(this.#at(id, page ? `page-${page}` : 'small')); return { type: data[0] === 0xff ? 'image/jpeg' : 'image/png', data } } catch { return null }
  }
  async page(id: string, page: number): Promise<Picture | null> {
    const r = this.#find(id)
    if (this.#info(r).kind !== 'pdf') return null
    const there = this.picture(id, page)
    if (there) return there
    const { picture } = (await readIn(this.#reader, { do: 'page', file: this.#content(r), page })) as { picture: string | null }
    if (!picture || !this.#row(id)) return null
    writeFileSync(this.#at(id, `page-${page}`), Buffer.from(picture, 'base64'), { mode: 0o600 })
    return this.picture(id, page)
  }
  /** The words of a PDF from the web, read in the same locked process. Nothing of it stays. */
  async words(data: Buffer, signal?: AbortSignal): Promise<string[]> {
    // The locked process reads a file, so it would lie on the disk for a moment.
    if (isUnkept()) throw new Error('This chat isn\'t kept, so it can\'t read a PDF from the web.')
    const file = this.#at(`web-${randomUUID()}`, 'content')
    mkdirSync(path.dirname(file), { recursive: true })
    try {
      writeFileSync(file, data, { mode: 0o600 })
      const { doc } = (await readIn(this.#reader, { do: 'read', kind: 'pdf', file }, 30_000)) as { doc: Doc }
      signal?.throwIfAborted()
      return partsOf(doc).flatMap((p) => p.text.split(/\n\s*\n/)).filter((t) => t.trim())
    } finally { rmSync(path.dirname(file), { recursive: true, force: true }) }
  }
  /**
   * A file that isn't one of the chat, such as one in the project folder. It is read in the same locked process from a copy, and only its words are kept,
   * in memory. `page`: for a scan, the picture of this page.
   */
  async outside(name: string, data: Buffer, page: number): Promise<Outside> {
    const is = known(name, data)
    if (is.kind === 'picture') {
      const size = sizeOf(data)
      if (!/^image\/(jpeg|png)$/.test(is.type) || data.length > FILE_LIMITS.smallBytes) return { ...is, parts: [], picture: null, why: 'Only PNG and JPEG pictures of up to 3 MB can be looked at from the folder.' }
      return { ...is, parts: [], picture: size && Math.max(size.width, size.height) > FILE_LIMITS.longestSide * 4 ? null : { type: is.type, data } as Picture, why: 'This picture is too large to look at. A smaller copy would work.' }
    }
    const sum = createHash('sha256').update(data).digest('hex'), file = this.#at(`folder-${randomUUID()}`, 'content')
    let doc = this.#outside.get(sum)
    if (doc && !doc.eyes) return { ...is, ...doc }
    mkdirSync(path.dirname(file), { recursive: true })
    try {
      writeFileSync(file, data, { mode: 0o600 })
      if (!doc) {
        const r = ((await readIn(this.#reader, { do: 'read', kind: is.kind, file })) as { doc: Doc & { eyes?: boolean } }).doc
        doc = { parts: partsOf(r), ...(r.pages !== undefined ? { pages: r.pages } : {}), ...(r.eyes ? { eyes: true } : {}), ...(r.note ? { note: r.note } : {}) }
        if (this.#outside.size >= 5) this.#outside.delete(this.#outside.keys().next().value!)
        this.#outside.set(sum, doc)
      }
      if (!doc.eyes) return { ...is, ...doc }
      const { picture } = (await readIn(this.#reader, { do: 'page', file, page })) as { picture: string | null }, seen = picture ? Buffer.from(picture, 'base64') : null
      return { ...is, ...doc, picture: seen && ({ type: seen[0] === 0xff ? 'image/jpeg' : 'image/png', data: seen } as Picture) }
    } finally { rmSync(path.dirname(file), { recursive: true, force: true }) }
  }
  /** Takes the first pages out of scans, so they are there when the message goes. */
  async ready(files: ChatFile[]): Promise<void> {
    for (const f of files) if (f.kind === 'pdf' && f.eyes) for (let n = 1; n <= Math.min(SCAN_PAGES, f.pages ?? 0); n++) await this.page(f.id, n).catch((e: unknown) => { console.error('scan:', message(e)); return null })
  }
  /** A file of this session, by its name or the start of its number. The newest comes first. `gone`: those the user went back from. */
  named(sessionId: string, which: string, gone: ReadonlySet<string> = new Set()): ChatFile {
    const w = which.trim().replace(/^\[|\]$/g, '').toLowerCase(), all = this.#rows("session = ? AND state = 'sent'", sessionId).reverse().filter((r) => !gone.has(r.id)).map((r) => this.#info(r))
    const f = all.find((x) => x.name.toLowerCase() === w) ?? all.find((x) => w.length >= 6 && x.id.startsWith(w)) ?? all.find((x) => w.length > 2 && x.name.toLowerCase().includes(w))
    if (!f) throw new Error(all.length ? `There is no file called ${which.slice(0, 100)} in this chat. There are: ${all.slice(0, 20).map((x) => x.name).join(', ')}.` : 'There are no files in this chat.')
    return f
  }
  /** All that lie there for good, the oldest first. */
  all(sessionId: string): ChatFile[] { return this.#rows("session = ? AND state = 'sent' AND small_of IS NULL", sessionId).map((r) => this.#info(r)) }
  /** One of them, only out of the place it is said to lie in. */
  remove(id: string, sessionId: string): void { if (this.#row(id)?.session === sessionId) this.#remove(id) }
  data(id: string): Buffer { return readFileSync(this.#content(this.#find(id))) }

  // For the user

  /** Windows learns that it came from somewhere else, so other programs treat it with care. */
  #out(id: string, to: string): void {
    copyFileSync(this.#content(this.#find(id)), to)
    if (process.platform === 'win32') try { writeFileSync(`${to}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n') } catch { /* only drives of Windows can keep this note */ }
  }
  save(id: string, to: string): void {
    const file = this.#info(this.#find(id)), end = endingOf(file.name)
    if (!path.isAbsolute(to)) throw new Error('Choose a place for the file.')
    // The ending says what it is. Another one could turn a text into something that runs.
    const at = end && endingOf(to) !== end ? `${to}.${end}` : to
    // The window asked about the name the user typed, not about this one.
    if (at !== to && existsSync(at)) throw new Error(`There is already a file called ${path.basename(at)} in this place. Choose another name.`)
    this.#out(id, at)
  }
  open(id: string): { path: string } {
    const file = this.#info(this.#find(id))
    if (!file.opens) throw new Error('This kind of file is not opened from here. Save it instead.')
    const to = path.join(ensure(path.join(this.#opened, randomUUID())), file.name)
    this.#out(id, to)
    return { path: to }
  }
  offers(): Offer[] { return this.#rows("offered = 1 AND state = 'sent'").map((r) => ({ sessionId: r.session, file: this.#info(r) })) }
  offer(id: string, on: boolean): void { this.#find(id); this.#db.prepare('UPDATE files SET offered = ? WHERE id = ?').run(on ? 1 : 0, id); this.#onOffers(this.offers()) }
  has(id: string): boolean { return existsSync(this.#at(id)) }
}
