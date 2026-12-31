import { lstat, readFile } from 'node:fs/promises'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { UsePlace, Uses } from '@app/shared'
import { filesFor, hits, SCRIPT, type Ask, type Hit } from '../agent/code.ts'
import { decode, encode } from '../agent/files.ts'
import type { Place } from '../agent/place.ts'
import { asking, typescriptFor, type Fix, type Spot, type TypeScript } from '../agent/server.ts'
import { counts } from '../schedule/remarks.ts'
import { safe } from './changes.ts'
import { markOf } from './pieces.ts'
import { namesIn } from './todos.ts'

const LARGEST = 1e6, MOST = 2_000, MOST_FILES = 20_000, SECONDS = 60, SHOWN = 240
/** So long it looks for the word at most, because somebody waits for it. */
const MS = 8_000
const CODE_NAME = /^[\p{L}_$][\p{L}\p{N}_$]*$/u, NAME = /^[\p{L}_$][\p{L}\p{N}_$-]*$/u
/** Words of the language, which can't be the name of anything. */
const TAKEN = new Set('await break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package private protected public'.split(' '))
const CHANGED = 'A file changed since you looked, so nothing was renamed. Look at the places again.'

/** All places of a word that stands by itself. In a name with a dash the dash belongs to it. */
export function wordIn(text: string, name: string): { line: number; col: number; text: string }[] {
  if (!text.includes(name)) return []
  const sign = `[\\p{L}\\p{N}_$${name.includes('-') ? '-' : ''}]`, find = new RegExp(`(?<!${sign})${name.replaceAll('$', '\\$')}(?!${sign})`, 'gu')
  return text.split(/\r\n|\r|\n/).flatMap((l, i) => (l.length > 5_000 ? [] : [...l.matchAll(find)].map((m) => ({ line: i + 1, col: m.index + 1, text: l.trim().slice(0, SHOWN) }))))
}
export interface Read { data: Buffer; text: string; encoding: NonNullable<ReturnType<typeof decode>>['encoding'] }
/** A file of the project as text. null when it can't be changed here: a link, a secret, no text, too large. */
export async function read(place: Place, name: string): Promise<Read | null> {
  const full = safe(place, name)
  if (!full) return null
  try { const is = await lstat(full); if (!is.isFile() || is.size > LARGEST) return null; const data = await readFile(full), t = decode(data); return t && { data, ...t } } catch { return null }
}
/** Which TypeScript knows this name, and where the question begins. null: none does. */
async function begin(place: Place, name: string, at: { path?: string; line?: number; col?: number }, signal: AbortSignal): Promise<{ from: Hit; ts: TypeScript; files: string[]; all: Hit[] } | null> {
  const s = at.path === undefined ? null : place.look(at.path)
  if (!CODE_NAME.test(name) || (s && !SCRIPT.test(s.full))) return null
  const all = await hits(place, name, null, signal), from = all.find((h) => h.weight > 0 && (!s || h.file === s.full) && (at.line === undefined || h.line === at.line) && (at.col === undefined || h.col === at.col)), ts = from && typescriptFor(place.root, path.dirname(from.file))
  return from && ts ? { from, ts, files: filesFor(place.root, from, all, ts), all } : null
}
const inOrder = (a: UsePlace, b: UsePlace): number => (a.path === b.path ? a.line - b.line || a.col - b.col : a.path < b.path ? -1 : 1)

/** Where a name stands in the whole project. `may`: whether the TypeScript of the project may be asked. */
export async function usesOf(place: Place, i: { name: string; path?: string; line?: number }, may: boolean, signal: AbortSignal, ask: Ask = asking): Promise<Uses> {
  const name = i.name.trim()
  if (!NAME.test(name)) throw new Error('Choose one name, without spaces or other signs.')
  const it = await begin(place, name, i, signal)
  if (it && may) {
    try {
      const { got, why } = await ask(it.ts, place.root, SECONDS, signal, async (k): Promise<{ got: Spot[]; why: string | null }> => {
        for (const f of it.files) k.open(f)
        // Exactly the places that a new name would change. When it can't be renamed, those that use it are still worth seeing.
        try { return { got: await k.rename(it.from, `${name}_`), why: null } } catch (e) { return { got: await k.uses(it.from), why: e instanceof Error ? e.message : String(e) } }
      })
      if (got.length) return await told(place, name, it, got, why)
    } catch (e) { return { ...await byWord(place, name), why: `${e instanceof Error ? e.message.replace(/ Use search_files instead\.$/, '') : String(e)} So only the word was looked for.` } }
  }
  return { ...await byWord(place, name), ...(it && !may ? { can: true as const } : {}) }
}
async function told(place: Place, name: string, it: { from: Hit; all: Hit[] }, got: Spot[], why: string | null): Promise<Uses> {
  const known = new Set(await namesIn(place)), files = new Map<string, Read | null>(), all: UsePlace[] = [], left = new Set<string>(), seen = new Set<string>()
  for (const g of got) {
    const at = place.look(g.file).shown, key = `${at}:${g.line}:${g.col}`
    if (seen.has(key)) continue
    seen.add(key)
    if (!files.has(at)) files.set(at, known.has(at) ? await read(place, at) : null)
    const f = files.get(at)
    if (f) all.push({ path: at, line: g.line, col: g.col, text: f.text.split(/\r\n|\r|\n/)[g.line - 1]?.trim().slice(0, SHOWN) ?? '' }); else left.add(at)
  }
  // There the word means something else, or it is a remark.
  for (const h of it.all) { const at = place.look(h.file).shown; if (!files.has(at)) left.add(at) }
  const from = place.look(it.from.file).shown
  return { name, by: 'code', all: all.sort(inOrder).slice(0, MOST), marks: marksOf(files), from: { path: from, line: it.from.line, col: it.from.col, text: '' }, ...(why ? { why, stuck: true as const } : {}), left: [...left].sort().slice(0, 100), more: all.length > MOST }
}
const marksOf = (files: Map<string, Read | null>): Record<string, string> => Object.fromEntries([...files].flatMap(([n, f]) => (f ? [[n, markOf(f.data)]] : [])))
async function byWord(place: Place, name: string): Promise<Uses> {
  const began = Date.now(), names = (await namesIn(place)).filter(counts), files = new Map<string, Read>(), all: UsePlace[] = []
  let more = names.length > MOST_FILES
  for (const n of names.slice(0, MOST_FILES)) {
    if (all.length > MOST || Date.now() - began > MS) { more = true; break }
    const f = await read(place, n), here = f ? wordIn(f.text, name) : []
    if (f && here.length) { files.set(n, f); all.push(...here.map((h) => ({ path: n, ...h }))) }
  }
  return { name, by: 'words', all: all.sort(inOrder).slice(0, MOST), marks: marksOf(files), left: [], more: more || all.length > MOST }
}

interface Renaming { name: string; to: string; from?: { path: string; line: number; col: number }; marks: Record<string, string>; without?: { path: string; line: number; col: number }[]; sure?: boolean }
/** Gives a name another one, in all places at once or in none. `save` stands around the change: it keeps the files as they are first, and gives back a name for the way back. */
export async function rename(place: Place, r: Renaming, signal: AbortSignal, save: (names: string[], change: () => void) => Promise<string>, ask: Ask = asking): Promise<{ taken?: string; places: number; files: number; clash?: string[] }> {
  const to = r.to.trim(), { name } = r
  if (to === name) throw new Error('This is the name it has already.')
  if (!NAME.test(name) || !(CODE_NAME.test(name) ? CODE_NAME : NAME).test(to) || TAKEN.has(to)) throw new Error('This can’t be a name in code. Use letters, digits and _ and begin with a letter.')
  let fixes: (Omit<Fix, 'file'> & { path: string })[]
  if (r.from) {
    const it = await begin(place, name, r.from, signal)
    if (!it) throw new Error(CHANGED)
    const known = new Set(await namesIn(place)), got = await ask(it.ts, place.root, SECONDS, signal, (k) => { for (const f of it.files) k.open(f); return k.rename(it.from, to) })
    // What Git passes over was made by a program, and stays as it is. The list said so.
    fixes = got.map(({ file, ...f }) => ({ ...f, path: place.look(file).shown })).filter((f) => known.has(f.path) && safe(place, f.path) !== null)
  } else {
    const is = await byWord(place, name), not = new Set(r.without?.map((w) => `${w.path}:${w.line}:${w.col}`))
    if (is.more) throw new Error('There are too many places to change them all at once.')
    // A file that came to it meanwhile was never shown.
    if (Object.keys(is.marks).some((n) => !Object.hasOwn(r.marks, n))) throw new Error(CHANGED)
    fixes = is.all.filter((u) => !not.has(`${u.path}:${u.line}:${u.col}`)).map((u) => ({ path: u.path, line: u.line, col: u.col, end: u.col + name.length, text: to }))
  }
  if (!fixes.length) throw new Error('No place is left to change.')
  if (fixes.length > MOST) throw new Error('There are too many places to change them all at once.')
  const next = new Map<string, { full: string; was: Buffer; data: Buffer }>(), clash: string[] = []
  let places = 0
  for (const n of [...new Set(fixes.map((f) => f.path))].sort()) {
    const f = await read(place, n), full = safe(place, n)
    if (!f || !full || !Object.hasOwn(r.marks, n) || markOf(f.data) !== r.marks[n]) throw new Error(CHANGED)
    if (wordIn(f.text, to).length) clash.push(n)
    const done = changed(f.text, name, fixes.filter((x) => x.path === n))
    places += done.places; next.set(n, { full, was: f.data, data: encode({ text: done.text, encoding: f.encoding }) })
  }
  if (clash.length && !r.sure) return { places: 0, files: 0, clash }
  const taken = await writeAll(place, next, save, CHANGED)
  return { taken, places, files: next.size }
}
/** Writes several files in one step, or none of them. `save` stands around it and gives back a name for the way back. */
export function writeAll(place: Place, next: ReadonlyMap<string, { full: string; was: Buffer; data: Buffer }>, save: (names: string[], change: () => void) => Promise<string>, newer: string): Promise<string> {
  return save([...next.keys()], () => {
    // Looked at once more, right before it happens.
    for (const [n, f] of next) if (safe(place, n) !== f.full || !same(f.full, f.was)) throw new Error(newer)
    const done: { full: string; was: Buffer }[] = []
    try { for (const f of next.values()) { done.push(f); writeFileSync(f.full, f.data) } } catch (e) {
      const open = done.filter((f) => { try { writeFileSync(f.full, f.was); return false } catch { return !same(f.full, f.was) } })
      throw new Error(open.length ? `A file could not be written, and ${open.map((f) => path.basename(f.full)).join(', ')} could not be put back.` : 'A file could not be written, so nothing was changed.', { cause: e })
    }
  })
}
const same = (full: string, data: Buffer): boolean => { try { return readFileSync(full).equals(data) } catch { return false } }
/** The text with all of its places changed. Each of them has to hold exactly the name, or nothing is changed. */
export function changed(text: string, name: string, fixes: { line: number; col: number; end: number; text: string }[]): { text: string; places: number } {
  const starts = [0, ...[...text.matchAll(/\r\n|\r|\n/g)].map((m) => m.index + m[0].length)], at = new Map<number, string>()
  for (const f of fixes) {
    const from = (starts[f.line - 1] ?? Infinity) + f.col - 1
    if (f.end - f.col !== name.length || text.slice(from, from + name.length) !== name || (at.has(from) && at.get(from) !== f.text)) throw new Error('One of the places doesn’t hold this name any more, so nothing was renamed. Look at the places again.')
    at.set(from, f.text)
  }
  let out = '', last = 0
  for (const [from, words] of [...at].sort((a, b) => a[0] - b[0])) { out += text.slice(last, from) + words; last = from + name.length }
  return { text: out + text.slice(last), places: at.size }
}
