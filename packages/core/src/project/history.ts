import { existsSync } from 'node:fs'
import type { ChangedFile, Commit, CommitLook, CommitName, FileChanges, History, LineOrigin } from '@app/shared'
import { decode } from '../agent/files.ts'
import type { Place } from '../agent/place.ts'
import { halfDone } from '../plan/copy.ts'
import { git, gitText, Offline, topOf } from '../team/git.ts'
import { byPath, safe } from './changes.ts'
import { piecesOf } from './pieces.ts'

const PAGE = 30, MOST_FILES = 500, LARGEST = 1e6
/** So much is compared for one look at a whole commit. The rest comes when somebody opens the file. */
const AT_ONCE = { files: 40, bytes: 2e6, ms: 1_500 }
const EXACT = '--literal-pathspecs', FIELDS = '%H%x00%P%x00%an%x00%cI%x00', PLAIN = ['--no-renames', '--no-ext-diff', '--no-textconv'], UTF8 = '--encoding=UTF-8'

/** Git, for something that needs no other computer. */
export async function local(folder: string, args: string[], how: Parameters<typeof git>[2] = {}): Promise<Buffer> {
  try { return await git(folder, args, { ms: 60_000, ...how }) } catch (e) { throw e instanceof Offline ? new Error('Git couldn’t finish this.') : e }
}
export const names = (out: Buffer | string): string[] => String(out).split('\0').filter(Boolean)
/** One line of somebody else, without signs that could hide or turn round what stands beside it. */
export const oneLine = (t: string, most = 200): string => t.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim().slice(0, most)
/** Why the user can't make a commit, or null. */
export async function nameless(folder: string): Promise<string | null> {
  return (await gitText(folder, ['config', 'user.email']))?.trim() && (await gitText(folder, ['config', 'user.name']))?.trim() ? null : 'Git doesn’t know yet who you are. Save the project once, there the app asks for a name.'
}
const nameOf = (id: string, who: string, at: string, title: string): CommitName => ({ id, title: oneLine(title) || 'Without a name', who: oneLine(who, 100), at })

interface Entry { path: string; kind: ChangedFile['kind']; was: string | null; is: string | null; /** A link or another project, not a file. */ odd: boolean }
interface Known { name: CommitName; text: string; parents: string[]; from: string; entries: Entry[]; outside: number }

/** What was saved in a project. All of it only reads, but for `revert`, which adds a commit and never changes one. */
export class Past {
  async list(place: Place, after?: string): Promise<History> {
    if (!topOf(place.root)) return { commits: [] }
    // The next page counts from the same commit, so nothing is told twice when a new one comes meanwhile.
    const [tip = '', skip = '0'] = after?.split('.') ?? [(await gitText(place.root, ['rev-parse', '--verify', '-q', 'HEAD']))?.trim() ?? '']
    if (!tip) return { commits: [] }
    const lines = String(await local(place.root, ['log', '--no-show-signature', '--no-color', UTF8, `--max-count=${PAGE + 1}`, `--skip=${skip}`, `--format=${FIELDS}%s`, tip, '--', ...(topOf(place.root) === place.root ? [] : ['.'])])).split('\n').filter(Boolean)
    const all = lines.slice(0, PAGE).map((l) => { const [id = '', parents = '', who = '', at = '', ...title] = l.split('\0'); return { parent: parents.split(' ')[0], ...nameOf(id, who, at, title.join(' ')) } }), counts = await this.#counts(place, all)
    return { commits: all.map(({ parent: _, ...c }): Commit => ({ ...c, files: counts.get(c.id) ?? 0 })), ...(lines.length > PAGE ? { next: `${tip}.${Number(skip) + PAGE}` } : {}) }
  }
  /** How many files each of them changed, all in one call. A commit that joins two branches is compared with the branch it stands on. */
  async #counts(place: Place, all: { id: string; parent?: string }[]): Promise<Map<string, number>> {
    const out = new Map(all.map((c) => [c.id, 0]))
    if (!all.length) return out
    const got = await local(place.root, ['diff-tree', '--stdin', '--root', '-r', '--name-only', '--no-renames', '-z', '--', '.'], { input: all.map((c) => `${c.id}${c.parent ? ` ${c.parent}` : ''}\n`).join(''), most: 64e6 }).catch(() => Buffer.alloc(0))
    let at = ''
    for (const n of names(got)) if (out.has(n)) at = n; else if (at) out.set(at, out.get(at)! + 1)
    return out
  }

  async #known(place: Place, id: string): Promise<Known> {
    const [sha = '', parents = '', who = '', at = '', ...body] = String(await local(place.root, ['log', '-1', '--no-show-signature', '--no-color', UTF8, `--format=${FIELDS}%B`, id, '--'])).split('\0'), [title = '', ...rest] = body.join(' ').trim().split('\n'), above = parents.split(' ').filter(Boolean)
    // The first commit is compared with nothing at all.
    const from = above[0] ?? String(await local(place.root, ['hash-object', '-t', 'tree', '--stdin'], { input: '' })).trim()
    const raw = names(await local(place.root, ['diff-tree', '-r', '--raw', '--no-abbrev', ...PLAIN, '--relative', '-z', from, sha, '--', '.'], { most: 64e6 })), entries: Entry[] = []
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const m = /^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) (\w)/.exec(raw[i]!)
      if (!m) break
      const file = (mode: string): boolean => mode === '000000' || mode.startsWith('100')
      entries.push({ path: raw[i + 1]!, kind: m[5] === 'A' ? 'added' : m[5] === 'D' ? 'deleted' : 'changed', was: m[5] === 'A' ? null : m[3]!, is: m[5] === 'D' ? null : m[4]!, odd: !file(m[1]!) || !file(m[2]!) })
    }
    const outside = topOf(place.root) === place.root ? 0 : names(await local(place.root, ['diff-tree', '-r', '--name-only', '--no-renames', '--no-relative', '-z', from, sha], { most: 64e6 })).length - entries.length
    return { name: nameOf(sha, who, at, title), text: rest.join('\n').replace(/[^\P{Cc}\n\t]/gu, '').trim().slice(0, 5_000), parents: above, from, entries: entries.sort(byPath), outside }
  }
  /** Why this one can't be taken back, as far as it can be said without looking at the files. */
  async #stays(place: Place, k: Known): Promise<string | undefined> {
    if (!k.parents.length) return 'This is the first commit, so everything else stands on it.'
    if (k.parents.length > 1) return 'This commit joins two branches, so it can’t be taken back here.'
    if (k.outside) return 'This commit also changed files outside of this folder.'
    if (!k.entries.length) return 'This commit changed no file.'
    return await gitText(place.root, ['merge-base', '--is-ancestor', k.name.id, 'HEAD']) === null ? 'This commit isn’t in the branch you are on.' : undefined
  }
  async look(place: Place, id: string, only?: string): Promise<CommitLook> {
    const k = await this.#known(place, id), shown = only === undefined ? k.entries.slice(0, MOST_FILES) : k.entries.filter((e) => e.path === only)
    if (only !== undefined && !shown.length) throw new Error('This file isn’t in the commit.')
    const counts = new Map(names(await local(place.root, ['diff-tree', '-r', '--numstat', '--ignore-cr-at-eol', ...PLAIN, '--relative', '-z', k.from, k.name.id, '--', '.'], { most: 64e6 })).flatMap((l): [string, string[]][] => { const m = /^(\d+|-)\t(\d+|-)\t([^]+)$/.exec(l); return m ? [[m[3]!, [m[1]!, m[2]!]]] : [] }))
    const files = shown.map((e): { e: Entry; file: ChangedFile } => {
      const [plus = '0', minus = '0'] = counts.get(e.path) ?? [], file: ChangedFile = { path: e.path, kind: e.kind, added: Number(plus) || 0, removed: Number(minus) || 0 }
      // Its lines may hold a key, also in an old commit.
      return { e, file: !safe(place, e.path) ? { path: e.path, kind: e.kind, added: 0, removed: 0, only: 'closed' } : plus === '-' || e.odd ? { ...file, only: 'binary' } : file }
    })
    const sizes = await this.#sizes(place, files.flatMap(({ e, file }) => (file.only ? [] : [e.was, e.is])).filter((x) => x !== null)), wanted: typeof files = []
    let bytes = 0
    for (const f of files) {
      if (f.file.only) continue
      const size = [f.e.was, f.e.is].map((x) => (x ? sizes.get(x) ?? 0 : 0))
      if (Math.max(...size) > LARGEST) f.file.only = 'large'
      else if (wanted.length < AT_ONCE.files && (bytes += size[0]! + size[1]!) <= AT_ONCE.bytes) wanted.push(f)
    }
    const text = await this.#read(place, wanted.flatMap(({ e }) => [e.was, e.is]).filter((x) => x !== null && sizes.has(x)) as string[]), pieces = new Map<string, FileChanges['pieces']>(), began = Date.now()
    for (const { e, file } of wanted) {
      if (only === undefined && Date.now() - began > AT_ONCE.ms) break
      const [a, b] = [e.was, e.is].map((x) => { const data = x === null ? Buffer.alloc(0) : text.get(x); return data && decode(data)?.text }), all = a === undefined || b === undefined ? null : piecesOf(a, b)
      if (all) pieces.set(e.path, all); else file.only = a === undefined || b === undefined ? 'binary' : 'large'
    }
    const stays = await this.#stays(place, k)
    return { ...k.name, ...(k.text ? { text: k.text } : {}), files: files.map(({ file }) => ({ file, pieces: pieces.get(file.path) ?? [], mark: '' })), more: only === undefined ? k.entries.length - shown.length : 0, outside: k.outside, ...(stays ? { stays } : {}) }
  }
  /** Sizes first, so one large file can't fill the memory. */
  async #sizes(place: Place, ids: string[]): Promise<Map<string, number>> {
    const all = [...new Set(ids)]
    if (!all.length) return new Map()
    const lines = String(await local(place.root, ['cat-file', '--batch-check=%(objecttype) %(objectsize)'], { input: `${all.join('\n')}\n` })).trim().split('\n')
    return new Map(all.flatMap((id, i): [string, number][] => { const m = /^blob (\d+)$/.exec(lines[i] ?? ''); return m ? [[id, Number(m[1])]] : [] }))
  }
  async #read(place: Place, ids: string[]): Promise<Map<string, Buffer>> {
    const all = [...new Set(ids)], out = new Map<string, Buffer>()
    if (!all.length) return out
    const data = await local(place.root, ['cat-file', '--batch=%(objectsize)'], { input: `${all.join('\n')}\n`, most: AT_ONCE.bytes * 2 + 1e5 })
    let at = 0
    for (const id of all) { const end = data.indexOf(10, at), size = Number(data.subarray(at, end)); out.set(id, data.subarray(end + 1, end + 1 + size)); at = end + 2 + size }
    return out
  }

  /** Takes a commit back with a new one. Only when nothing in its files would be lost, and when it doesn't work everything is as before. */
  async revert(place: Place, id: string): Promise<{ sha: string; title: string; files: number }> {
    const top = topOf(place.root)
    if (!top) throw new Error('This folder has no Git yet.')
    const half = await halfDone(top)
    if (half) throw new Error(`A ${half} is not finished in this project. Finish it first.`)
    const k = await this.#known(place, id), stays = await this.#stays(place, k) ?? await nameless(place.root)
    if (stays) throw new Error(stays)
    if (names(await local(top, ['diff', '--cached', '--name-only', '--no-renames', '--no-ext-diff', '-z'])).length) throw new Error('Some files are put aside for a commit already. Save them first.')
    const paths = new Set(k.entries.map((e) => e.path)), open = names(await local(place.root, ['diff', 'HEAD', '--name-only', ...PLAIN, '--relative', '-z', '--', '.'], { most: 64e6 })).filter((p) => paths.has(p))
    if (open.length) throw new Error(`You have changes in ${open[0]}${open.length > 1 ? ` and ${open.length - 1} more of its files` : ''} that aren’t saved. Save them or take them back first.`)
    // A file it took away would come back. One that only this computer has may stand there now, also one that Git passes over.
    const back = k.entries.filter((e) => e.kind === 'deleted').map((e) => e.path)
    for (let i = 0; i < back.length; i += 100) {
      const part = back.slice(i, i + 100), known = new Set(names(await local(place.root, [EXACT, 'ls-tree', '-z', '--name-only', 'HEAD', '--', ...part]))), own = part.find((p) => { const s = safe(place, p); return !known.has(p) && existsSync(s ?? place.look(p).full) })
      if (own) throw new Error(`${own} would come back, but there is a file of yours in its place that isn’t saved. Move it first.`)
    }
    try { await local(place.root, ['revert', '--no-edit', k.name.id], { ms: 300_000 }) } catch (e) {
      const clash = names(await gitText(top, ['diff', '--name-only', '--diff-filter=U', '-z']) ?? '')
      // Nothing was open before, so what is open now is this one, and only this one is ended.
      if (await halfDone(top) === 'revert') await local(top, ['revert', '--abort'], { ms: 300_000 })
      throw clash.length ? new Error(`Later commits changed the same lines in ${clash[0]}${clash.length > 1 ? ` and ${clash.length - 1} more` : ''}, so it can’t be taken back by itself. Nothing was changed.`) : e
    }
    const sha = String(await local(place.root, ['rev-parse', 'HEAD'])).trim()
    return { sha, title: oneLine(`Revert "${k.name.title}"`), files: k.entries.length }
  }

  /** The commit that last changed a line, as the file is now. */
  async line(place: Place, name: string, line: number): Promise<LineOrigin> {
    if (!safe(place, name)) throw new Error('The app doesn’t open this file, because it may hold passwords or keys.')
    if (!topOf(place.root)) return { bare: true }
    if (!names(await gitText(place.root, [EXACT, 'ls-tree', '-z', '--name-only', 'HEAD', '--', name]) ?? '').length) return {}
    const [first = '', ...lines] = String(await local(place.root, ['blame', '--porcelain', '--no-textconv', UTF8, '-L', `${line},${line}`, '--', name])).split('\n'), id = first.split(' ')[0]!
    if (/^0+$/.test(id)) return {}
    // The line itself begins with a tab, and stands last.
    const say = (what: string): string => lines.find((l) => l.startsWith(`${what} `))?.slice(what.length + 1) ?? '', at = new Date(Number(say('committer-time')) * 1_000)
    return { from: nameOf(id, say('author'), Number.isNaN(at.getTime()) ? '' : at.toISOString(), say('summary')) }
  }
}
