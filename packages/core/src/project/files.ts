import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import type { FileText, FolderList } from '@app/shared'
import { decode, encode } from '../agent/files.ts'
import { SKIPPED, type Place, type Spot } from '../agent/place.ts'
import { isNotebook, LARGEST_NOTEBOOK, notebookPage, readNotebook } from '../files/notebook.ts'
import { markOf } from './pieces.ts'

const LARGEST = 1e6, LARGEST_PICTURE = 8e6, MOST = 1_000
const CHANGED = 'This file changed since you opened it, so nothing was saved. Your words are still here.', CLOSED = 'This file may hold passwords or keys, so it stays closed here.'
const inOrder = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })
const missing = (): Error => new Error('This file isn’t in the project any more.')

/** The files of a project, to look at and to write in by hand. Nothing outside the folder is opened. */
export class ProjectFiles {
  #o: { place: (sessionId: string) => Place; /** All names in the project that are known. */ names: (place: Place) => Promise<string[]> }
  constructor(o: { place: (sessionId: string) => Place; names: (place: Place) => Promise<string[]> }) { this.#o = o }

  /** One folder. What was downloaded or built has its name at the end and isn't opened. */
  async folder(sessionId: string, at: string): Promise<FolderList> {
    const place = this.#o.place(sessionId), here = spot(place, at || '.'), folders: string[] = [], files: string[] = [], left: string[] = []
    if (!here) throw new Error('This folder isn’t in the project.')
    const all = await readdir(here.full, { withFileTypes: true }).catch(() => { throw new Error('This folder isn’t there any more.') }), base = here.shown === '.' ? '' : `${here.shown}/`
    for (const e of all) {
      // A link can lead anywhere, so it is followed first.
      const to = e.isSymbolicLink() ? spot(place, base + e.name) : null, is = e.isSymbolicLink() ? to && (await stat(to.full).catch(() => null)) : e
      if (!is || e.name === '.git' || !spot(place, base + e.name)) continue
      if (is.isDirectory()) (SKIPPED.has(e.name) ? left : folders).push(e.name)
      else if (is.isFile()) files.push(e.name)
    }
    const shown = folders.sort(inOrder).slice(0, MOST), rest = files.sort(inOrder).slice(0, MOST)
    return { path: base.slice(0, -1), folders: shown, files: rest, left: left.sort(inOrder), more: folders.length - shown.length + files.length - rest.length }
  }
  /** Which file of the project is meant by a name as people and models write it: whole, from the folder, or only its end. null when none is, or more than one. */
  async where(sessionId: string, names: readonly string[]): Promise<(string | null)[]> {
    const place = this.#o.place(sessionId)
    let known: string[] | null = null
    const out: (string | null)[] = []
    for (const n of names) {
      const name = n.replaceAll('\\', '/').replace(/^(?:\.\/)+/, ''), s = spot(place, name)
      if (s && (await stat(s.full).then((x) => x.isFile(), () => false))) { out.push(s.shown); continue }
      const fits = /^(?:[a-z]:|\/|\.\.)/i.test(name) ? [] : (known ??= await this.#o.names(place)).filter((f) => f.endsWith(`/${name}`)), only = fits.length === 1 ? spot(place, fits[0]!) : null
      out.push(only && (await stat(only.full).then((x) => x.isFile(), () => false)) ? only.shown : null)
    }
    return out
  }
  async read(sessionId: string, name: string): Promise<FileText> {
    const [shown] = await this.where(sessionId, [name])
    if (!shown) throw missing()
    const s = this.#o.place(sessionId).look(shown)
    if (s.secret) return { path: shown, only: 'closed' }
    const is = await stat(s.full).catch(() => { throw missing() }), drawn = /\.svg$/i.test(shown)
    if (is.size > (pictureOf(shown) ? LARGEST_PICTURE : isNotebook(shown) ? LARGEST_NOTEBOOK : LARGEST)) return { path: shown, only: 'large' }
    const data = await readFile(s.full).catch(() => { throw missing() }), kind = pictureOf(shown), picture = kind && data.length ? { picture: `data:${kind};base64,${data.toString('base64')}` } : {}
    if (kind && !drawn) return { path: shown, only: 'binary', ...picture }
    const nb = isNotebook(shown) ? readNotebook(decode(data)?.text ?? '') : null, page = nb?.cells.length ? { page: notebookPage(nb) } : {}
    const text = data.length > LARGEST ? undefined : decode(data)?.text
    return text === undefined ? { path: shown, only: data.length > LARGEST ? 'large' : 'binary', ...picture, ...page } : { path: shown, text: text.replace(/\r\n?/g, '\n'), mark: markOf(data), ...picture, ...page }
  }
  /** What the user wrote by hand. `save` stands around the change: it keeps the file as it is first, and gives back a name for the way back. */
  async write(sessionId: string, name: string, mark: string, text: string, save: (place: Place, name: string, change: () => void) => Promise<string>): Promise<{ path: string; mark: string; taken?: string }> {
    const place = this.#o.place(sessionId), s = spot(place, name)
    if (!s || s.shown === '.') throw new Error('This place isn’t in the project.')
    if (s.secret) throw new Error(CLOSED)
    const before = now(s.full)
    if (markOf(before) !== mark) throw new Error(mark ? CHANGED : 'There is a file with this name already.')
    const was = before ? decode(before) : { text: '', encoding: 'utf8' as const }
    if (!was) throw new Error('This file isn’t text.')
    const next = encode({ ...was, text: withEnds(was.text, text) })
    if (next.length > LARGEST) throw new Error('This is too long to be saved here.')
    if (before?.equals(next)) return { path: s.shown, mark }
    const taken = await save(place, s.shown, () => {
      // Looked at once more, right before it happens. A folder can become a link meanwhile.
      if (spot(place, name)?.full !== s.full || markOf(now(s.full)) !== mark) throw new Error(CHANGED)
      mkdirSync(path.dirname(s.full), { recursive: true }); writeFileSync(s.full, next)
    })
    return { path: s.shown, mark: markOf(next), taken }
  }
}
const PICTURES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml' }
const pictureOf = (name: string): string | undefined => PICTURES[path.extname(name).slice(1).toLowerCase()]
/** null: there is none. */
function now(full: string): Buffer | null { try { return readFileSync(full) } catch (e) { const { code } = e as { code?: string }; if (code === 'ENOENT') return null; throw code === 'EISDIR' ? new Error('This is a folder.') : e } }
/** The window has the same line end everywhere. Lines that stayed get their own one back, and new ones get the one most lines of the file have, so that only what was written is different. */
export function withEnds(was: string, text: string): string {
  if (!was.includes('\r')) return text
  const parts = was.split(/(\r\n|\r|\n)/), old = parts.filter((_, i) => i % 2 === 0), ends = parts.filter((_, i) => i % 2 === 1), lines = text.split('\n'), count = (e: string): number => ends.filter((x) => x === e).length
  const usual = ['\r\n', '\n', '\r'].reduce((a, b) => (count(b) > count(a) ? b : a)), most = Math.min(old.length, lines.length)
  let head = 0, tail = 0
  while (head < most && old[head] === lines[head]) head++
  while (tail < most - head && old[old.length - 1 - tail] === lines[lines.length - 1 - tail]) tail++
  return lines.map((l, i) => (i === lines.length - 1 ? l : l + ((i < head ? ends[i] : i >= lines.length - tail ? ends[old.length - lines.length + i] : undefined) ?? usual))).join('')
}
function spot(place: Place, name: string): Spot | null { try { const s = place.look(name); return s.inside && !s.git && !s.app ? s : null } catch { return null } }
