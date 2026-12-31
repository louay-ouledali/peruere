import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { undoneIn } from '@app/shared'
import path from 'node:path'
import type { AppEvent, ChangedFile, ChangePiece, FileChanges, PieceDeed, ProjectChanges } from '@app/shared'
import { pairsOf } from '../agent/changes.ts'
import { decode, encode } from '../agent/files.ts'
import type { Place } from '../agent/place.ts'
import type { Undo } from '../parts.ts'
import { git, gitText, topOf } from '../team/git.ts'
import { markOf, piecesOf, without } from './pieces.ts'

const MOST_FILES = 500, MOST_READ = 200, LARGEST = 1e6, MOST_KEPT = 300
/** For each folder: which pieces of which file the user keeps. */
export type KeptPieces = Record<string, Record<string, string[]>>
interface ChangesOptions {
  place: (sessionId: string) => Place
  /** Those that still count. */
  events: (sessionId: string) => AppEvent[]
  undo: () => Undo | null
  read: () => KeptPieces | null
  write: (k: KeptPieces) => void
}
/** How the file was. null: it wasn't there. undefined: nobody can say. */
type Before = Buffer | null | undefined

/** What is different in a project, and what the user does with each piece. The files are the truth: nothing is kept but which pieces the user has settled. */
export class Changes {
  #o: ChangesOptions
  constructor(o: ChangesOptions) { this.#o = o }

  async list(sessionId: string): Promise<ProjectChanges | null> {
    const place = this.#o.place(sessionId), all = await this.fromGit(place) ?? await this.#chat(sessionId, place)
    if (!all) return null
    const kept = this.#o.read()?.[place.root] ?? {}
    const files = await Promise.all(all.files.slice(0, MOST_FILES).map(async (f): Promise<ChangedFile> => {
      if (!kept[f.path]) return f
      const now = await this.one(sessionId, f.path).catch(() => null)
      return now?.file.kept ? { ...f, kept: true } : f
    }))
    return { from: all.from, ...(all.branch ? { branch: all.branch } : {}), files, more: Math.max(0, all.files.length - files.length) }
  }
  /** null: there is no Git, or no commit yet. */
  async fromGit(place: Place): Promise<{ from: 'git'; branch?: string; files: ChangedFile[] } | null> {
    if (!topOf(place.root) || await gitText(place.root, ['rev-parse', '--verify', '-q', 'HEAD']) === null) return null
    const [counts, kinds, fresh, branch] = await Promise.all([
      // Programs the project names for comparing files are not started.
      git(place.root, ['diff', 'HEAD', '--numstat', '--ignore-cr-at-eol', '--no-renames', '--no-ext-diff', '--no-textconv', '--relative', '-z', '--', '.']), git(place.root, ['diff', 'HEAD', '--name-status', '--no-renames', '--no-ext-diff', '--no-textconv', '--relative', '-z', '--', '.']),
      git(place.root, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.']), gitText(place.root, ['symbolic-ref', '--short', '-q', 'HEAD']),
    ])
    const kind = new Map<string, ChangedFile['kind']>(), k = String(kinds).split('\0')
    for (let i = 0; i + 1 < k.length; i += 2) kind.set(k[i + 1]!, k[i] === 'A' ? 'added' : k[i] === 'D' ? 'deleted' : 'changed')
    const files = String(counts).split('\0').flatMap((l): ChangedFile[] => { const m = /^(\d+|-)\t(\d+|-)\t([^]+)$/.exec(l); return m ? [this.#shown(place, { path: m[3]!, kind: kind.get(m[3]!) ?? 'changed', added: Number(m[1]) || 0, removed: Number(m[2]) || 0, ...(m[1] === '-' ? { only: 'binary' as const } : {}) })] : [] })
    // Git leaves one out of the counts when only its line ends are different.
    const counted = new Set(files.map((f) => f.path))
    for (const [name, is] of kind) if (!counted.has(name)) files.push(this.#shown(place, { path: name, kind: is, added: 0, removed: 0 }))
    for (const [i, name] of String(fresh).split('\0').filter(Boolean).entries()) files.push(this.#fresh(place, name, i < MOST_READ))
    return { from: 'git', ...(branch?.trim() ? { branch: branch.trim() } : {}), files: files.sort(byPath) }
  }
  #shown(place: Place, f: ChangedFile): ChangedFile {
    const s = safe(place, f.path)
    if (!s) return { path: f.path, kind: f.kind, added: 0, removed: 0, only: 'closed' }
    if (f.only) return f
    try { if (statSync(s).size > LARGEST) return { ...f, only: 'large' } } catch { /* deleted */ }
    return f
  }
  #fresh(place: Place, name: string, reads: boolean): ChangedFile {
    const f: ChangedFile = { path: name, kind: 'added', added: 0, removed: 0 }, s = safe(place, name)
    if (!s) return { ...f, only: 'closed' }
    try {
      const is = statSync(s)
      if (!is.isFile() || is.size > LARGEST) return { ...f, only: 'large' }
      if (!reads) return f
      const text = decode(readFileSync(s))?.text
      return text === undefined ? { ...f, only: 'binary' } : { ...f, added: text ? text.replace(/\n$/, '').split('\n').length : 0 }
    } catch { return f }
  }
  /** For each file the state of the folder before this chat changed it for the first time. */
  #firsts(sessionId: string): Map<string, string[]> {
    const events = this.#o.events(sessionId), undone = undoneIn(events)
    const pairs = events.flatMap((e) => (e.type === 'answer.started' && !undone.has(e.messageId) ? pairsOf(events, e.messageId) : [])).filter((p) => p.before !== p.after)
    return new Map(pairs.map((p) => [p.before, [p.after]]))
  }
  async #chat(sessionId: string, place: Place): Promise<{ from: 'chat'; branch?: undefined; files: ChangedFile[] } | null> {
    const undo = this.#o.undo(), firsts = this.#firsts(sessionId)
    if (!undo) return null
    if (!firsts.size) return { from: 'chat', files: [] }
    const { id: now } = await undo.snapshot(place.root), out = new Map<string, ChangedFile | null>()
    for (const [before, [after]] of firsts) {
      const mine = (await undo.changes(before, after!)).filter((c) => !out.has(c.path)).map((c) => c.path)
      if (!mine.length) continue
      const all = new Map((await undo.changes(before, now)).map((c) => [c.path, c]))
      // One that is back as it was is no change.
      for (const p of mine) { const c = all.get(p); out.set(p, c ? this.#shown(place, { path: p, kind: c.kind, added: c.addedLines, removed: c.removedLines, ...(c.diff === null ? { only: 'binary' as const } : {}) }) : null) }
    }
    return { from: 'chat', files: [...out.values()].filter((f) => f !== null).sort(byPath) }
  }

  async #before(sessionId: string, place: Place, name: string): Promise<Before> {
    if (topOf(place.root) && await gitText(place.root, ['rev-parse', '--verify', '-q', 'HEAD']) !== null) {
      if (!String(await git(place.root, ['ls-tree', '-z', '--name-only', 'HEAD', '--', name]))) return null
      // As Git would write it into the folder, with the line ends of this computer.
      return git(place.root, ['cat-file', '--filters', `HEAD:./${name}`]).catch(() => undefined)
    }
    const undo = this.#o.undo()
    if (!undo?.read) return undefined
    for (const [before, [after]] of this.#firsts(sessionId)) if ((await undo.changes(before, after!)).some((c) => c.path === name)) return undo.read(before, name)
    return undefined
  }
  async #load(sessionId: string, name: string): Promise<{ place: Place; full: string; before: Before; now: Buffer | null; all: ChangePiece[] | null; file: ChangedFile }> {
    const place = this.#o.place(sessionId), full = safe(place, name)
    if (!full) throw new Error('The app doesn\'t open this file, because it may hold passwords or keys.')
    let now: Buffer | null = null
    try { const is = statSync(full); if (!is.isFile()) throw new Error('This is not a file.'); if (is.size > LARGEST * 8) throw new Error('This file is too large for this.'); now = readFileSync(full) } catch (e) { if ((e as { code?: string }).code !== 'ENOENT') throw e }
    const before = await this.#before(sessionId, place, name), file: ChangedFile = { path: name, kind: before === null ? 'added' : now ? 'changed' : 'deleted', added: 0, removed: 0 }
    const a = before ? decode(before)?.text : before === null ? '' : undefined, b = now ? decode(now)?.text : ''
    const large = Math.max(before?.length ?? 0, now?.length ?? 0) > LARGEST, all = a === undefined || b === undefined || large ? null : piecesOf(a, b)
    if (!all) return { place, full, before, now, all, file: { ...file, only: large ? 'large' : 'binary' } }
    for (const p of all) for (const l of p.lines) if (l.sign === '+') file.added++; else if (l.sign === '-') file.removed++
    return { place, full, before, now, all, file }
  }
  async one(sessionId: string, name: string): Promise<FileChanges> {
    const { place, before, now, all, file } = await this.#load(sessionId, name), mark = markOf(now), kept = new Set(this.#o.read()?.[place.root]?.[name])
    const pieces = (all ?? []).map((p) => (kept.has(p.id) ? { ...p, kept: true as const } : p)), done = pieces.length ? pieces.every((p) => p.kept) : kept.has(`all ${mark}`)
    return { file: { ...file, ...(done ? { kept: true as const } : {}) }, pieces, mark: this.#seen(now, before) }
  }
  /** What the user looked at: the file and what it is compared with. A commit made meanwhile changes only the second. */
  #seen(now: Buffer | null, before: Before): string { return markOf(Buffer.from(`${markOf(now)} ${before === undefined ? '' : markOf(before)}`)) }
  /** `save` stands around the change: it keeps the file as it is first, and gives back a name for the way back. */
  async piece(sessionId: string, name: string, mark: string, piece: string | undefined, deed: PieceDeed, save: (place: Place, name: string, change: () => void) => Promise<string>): Promise<{ taken?: string }> {
    const { place, full, before, now, all, file } = await this.#load(sessionId, name)
    if (this.#seen(now, before) !== mark) throw new Error('This file changed since you looked at it, so nothing was done. Look at it again.')
    const one = piece === undefined ? null : all?.find((p) => p.id === piece)
    if (one === undefined) throw new Error('This piece is no longer there. Look at the file again.')
    if (deed !== 'back') { this.#keep(place.root, name, one ? [one.id] : all?.length ? all.map((p) => p.id) : [`all ${markOf(now)}`], deed === 'keep'); return {} }
    if (before === undefined) throw new Error('Nobody knows any more how this file was, so it can\'t be taken back.')
    let next: Buffer | null = before
    // A new file as one piece, or a deleted one, comes and goes whole.
    if (one && file.kind === 'changed') { const is = decode(now!)!; next = encode({ ...is, text: without(decode(before!)!.text, is.text, one) }) }
    const taken = await save(place, name, () => {
      // Looked at once more, right before it happens. A folder can become a link meanwhile.
      if (safe(place, name) !== full || markOf(read(full)) !== markOf(now)) throw new Error('This file changed since you looked at it, so nothing was done. Look at it again.')
      if (next) { mkdirSync(path.dirname(full), { recursive: true }); writeFileSync(full, next) } else rmSync(full)
    })
    return { taken }
  }
  #keep(root: string, name: string, ids: string[], on: boolean): void {
    const all = { ...this.#o.read() }, folder = { ...all[root] }, now = new Set(folder[name])
    for (const id of ids) if (on) now.add(id); else now.delete(id)
    delete folder[name]
    if (now.size) folder[name] = [...now].slice(-MOST_KEPT)
    delete all[root]
    if (Object.keys(folder).length) all[root] = Object.fromEntries(Object.entries(folder).slice(-MOST_KEPT))
    this.#o.write(Object.fromEntries(Object.entries(all).slice(-50)))
  }
}
const read = (full: string): Buffer | null => { try { return readFileSync(full) } catch { return null } }
export const byPath = (a: { path: string }, b: { path: string }): number => (a.path < b.path ? -1 : 1)
/** Where it lies, or null when it isn't shown: outside, of the app or of Git, or one that may hold a key. */
export function safe(place: Place, name: string): string | null { try { const s = place.look(name); return s.inside && !s.secret && !s.git && !s.app ? s.full : null } catch { return null } }
