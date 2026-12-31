import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type { Named } from '@app/shared'
import { filesOf } from '../plan/files.ts'
import { KEY_SHAPES } from '../team/git.ts'
import type { Place } from './place.ts'

/** What the app knows of one file: names it defines, and names of files it asks for. */
export interface Known { names: string[]; asks: string[] }

/** About 400 tokens. */
const ROOM = 1_300
const MOST_FILES = 3_000, MOST_READ = 1_200, LARGEST = 200_000, FRESH_MS = 60_000, WAIT_MS = 1_500
const JS = [/^export\s+(?:default\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|const|enum)\s+([\w$]+)/gm, /^(?:async\s+)?(?:function\*?|class)\s+([\w$]+)/gm], C = [/^(?:typedef\s+)?(?:class|struct|enum|union)\s+(\w+)/gm, /^[A-Za-z_][\w \t*&:<>,]{0,120}?\b(\w+)[ \t]*\([^;{}\n]{0,200}\)[ \t]*(?:const[ \t]*)?\{/gm]
const BIG = [/^[ \t]*(?:(?:public|internal|open|abstract|final|sealed|static|partial|data)\s+)*(?:class|interface|enum|record|object|struct|trait|protocol)\s+(\w+)/gm]
/** Simple patterns, so a name can be missed. The map says so. */
const LANGUAGES: Record<string, RegExp[]> = {
  ts: JS, tsx: JS, mts: JS, cts: JS, js: JS, jsx: JS, mjs: JS, cjs: JS, vue: JS, svelte: JS, py: [/^(?:async\s+)?def\s+([a-zA-Z]\w*)/gm, /^class\s+(\w+)/gm], go: [/^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)/gm, /^type\s+(\w+)/gm], rs: [/^[ \t]*pub(?:\([^)]*\))?\s+(?:async\s+)?(?:fn|struct|enum|trait)\s+(\w+)/gm],
  // A page is known by the names its parts go by, a sheet of styles by its classes.
  html: [/\bid=["']([\w-]{2,60})["']/g], htm: [/\bid=["']([\w-]{2,60})["']/g], css: [/(?:^|[}\s,>+~])[.#]([A-Za-z_][\w-]{1,60})(?=[^{};]*\{)/gm],
  java: BIG, cs: BIG, kt: [...BIG, /^(?:suspend\s+)?fun\s+(?:[\w<>]+\.)?(\w+)/gm], swift: [...BIG, /^(?:public\s+)?func\s+(\w+)/gm], php: [...BIG, /^function\s+(\w+)/gm], rb: [/^[ \t]*(?:class|module)\s+(\w+)/gm, /^def\s+(\w+)/gm], c: C, h: C, cc: C, cpp: C, hpp: C,
}
const ASKS = /(?:\bfrom\s+|\bimport\s+|\brequire\(\s*|\bimport\(\s*|#include\s+|\buse\s+)["'<]?([\w@./:-]+)/g
const FIRST = /^(index|main|app|server|cli|mod|lib|__main__|program)$/i
const endingOf = (f: string): string => path.posix.extname(f).slice(1).toLowerCase(), stemOf = (f: string): string => path.posix.basename(f).replace(/\.\w+$/, '')
const clean = (t: string): string => t.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 120)
const isCode = (f: string): boolean => Object.hasOwn(LANGUAGES, endingOf(f))
const isTest = (f: string): boolean => /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.|(^|\/)test_/i.test(f)

export function readNames(file: string, text: string): Known {
  const names = (LANGUAGES[endingOf(file)] ?? []).flatMap((r) => [...text.matchAll(r)].map((m) => ({ at: m.index, name: m[1]! }))).sort((a, b) => a.at - b.at).map((m) => m.name).filter((n) => !/^(if|for|while|switch|return|main)$/.test(n))
  return { names: [...new Set(names)], asks: [...new Set([...text.matchAll(ASKS)].map((m) => { const last = m[1]!.split(/[/:]|\.(?=[A-Za-z_]\w*$)/).filter(Boolean); return (/^(ts|js|tsx|jsx|mjs|h|hpp|py)$/.test(last.at(-1) ?? '') ? last.at(-2) : last.at(-1)) ?? '' }).filter((x) => x.length > 1))] }
}

const KEY = new RegExp(KEY_SHAPES)
/** A file or a name with the shape of a key never stands in the map. */
const plainly = (t: string): boolean => !KEY.test(t)

/** What a `.gitignore` leaves out, as far as its simple forms go. The last rule that fits counts. */
export function ignored(rules: string): (file: string) => boolean {
  const all = rules.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).slice(0, 500).map((line) => {
    const no = line.startsWith('!'), body = (no ? line.slice(1) : line).replace(/\/(\*\*)?$/, ''), rooted = body.replace(/^\*\*\//, '').includes('/')
    const inner = body.replace(/^\*\*\//, '').replace(/^\//, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, (s) => (s === '**/' ? '(?:.*/)?' : s === '**' ? '.*' : s === '*' ? '[^/]*' : '[^/]'))
    return { no, fits: new RegExp(`${rooted ? '^' : '(?:^|/)'}${inner}(?:/|$)`) }
  })
  return (file) => all.reduce((out, r) => (r.fits.test(file) ? !r.no : out), false)
}

/** How large the map may be, in letters: a small part of what the model can hold, less for a small one. `under`: the one below a list of files, which comes on top. */
export function roomFor(tokens: number, under = false): number {
  const share = (tokens < 16_000 ? 0.03 : 0.04) / (under ? 3 : 1)
  return Math.min(under ? 3_000 : 8_000, Math.round(tokens * share * 3))
}
/** What makes a file matter more right now: it was changed lately, or the words of the question stand in its path or its names. */
export interface Near { changed?: ReadonlyMap<string, number>; words?: string }
function nearness(known: ReadonlyMap<string, Known>, near: Near): (f: string) => number {
  const last = [...(near.changed ?? [])].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([f]) => f)
  const words = [...new Set((near.words ?? '').toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter((w) => w.length > 4).map((w) => w.slice(0, 6)))].slice(0, 40)
  return (f) => {
    const at = last.indexOf(f), text = `${f} ${known.get(f)?.names.join(' ') ?? ''}`.toLowerCase()
    return (at < 0 ? 0 : 20 - at) + Math.min(120, words.filter((w) => text.includes(w)).length * 40)
  }
}

/** The map as the model gets it: folders, then the files that matter most, with the names in them. '' when the project is so small that a look at the folder says the same. */
export function drawMap(files: string[], known: ReadonlyMap<string, Known>, scripts: string[] = [], room = ROOM, near: Near = {}): string {
  const code = files.filter(isCode)
  if (code.length < 4) return ''
  const folders = new Map<string, number>()
  for (const f of files) { const parts = f.split('/').slice(0, -1).slice(0, 3); const at = parts.join('/'); folders.set(at, (folders.get(at) ?? 0) + 1) }
  const wanted = new Map<string, number>()
  for (const k of known.values()) for (const a of k.asks) wanted.set(a, (wanted.get(a) ?? 0) + 1)
  // Many files are called index. Then the folder is what others ask for.
  const worth = (f: string): number => Math.min(30, wanted.get(/^(index|mod|__init__)$/.test(stemOf(f)) ? path.posix.basename(path.posix.dirname(f)) : stemOf(f)) ?? 0) + (FIRST.test(stemOf(f)) ? 5 / f.split('/').length : 0) - (isTest(f) ? 1_000 : 0)
  const close = nearness(known, near), rank = (f: string): number => worth(f) + (isTest(f) ? 0 : close(f))
  const head = 'Map of the project, made by the app from the files. It is only a part, so look before you rely on it.', lines = [head]
  let left = room - head.length
  const add = (line: string): boolean => { if (line.length + 1 > left) return false; lines.push(line); left -= line.length + 1; return true }
  if (scripts.length) add(`Scripts: ${clean(scripts.slice(0, 12).join(', '))}`)
  const big = [...folders].filter(([at]) => at).sort((a, b) => b[1] - a[1]), some: string[] = []
  for (const [at, n] of big) { const s = `${clean(at)} ${n}`; if (some.join(', ').length + s.length > room * 0.25) break; some.push(s) }
  if (some.length) add(`Folders, with the number of files: ${some.sort().join(', ')}${big.length > some.length ? ', and others' : ''}`)
  for (const f of code.filter((x) => plainly(x) && known.get(x)?.names.some(plainly)).sort((a, b) => rank(b) - rank(a) || a.split('/').length - b.split('/').length || (a < b ? -1 : 1))) {
    if (isTest(f)) break
    const names = known.get(f)!.names.filter(plainly), shown = names.slice(0, 8)
    if (!add(`${clean(f)}: ${shown.join(', ')}${names.length > shown.length ? ', ...' : ''}`) && left < 60) break
  }
  return lines.length > 1 ? lines.join('\n') : ''
}

/** How well something fits what was typed. 0: not at all. The letters in their order are enough, but the beginning of a word counts more. */
function worthOf(name: string, words: string): number {
  const n = name.toLowerCase(), base = n.slice(n.lastIndexOf('/') + 1)
  if (base === words) return 100
  if (base.startsWith(words)) return 80
  if (base.includes(words)) return 60
  if (n.includes(words)) return 40
  let at = -1
  for (const c of words) { at = n.indexOf(c, at + 1); if (at < 0) return 0 }
  return words.length > 2 ? 15 : 0
}
/** What fits, the best first. Without words the files that lie nearest. */
export function findNamed(files: readonly string[], known: ReadonlyMap<string, Known>, words: string, most = 12): Named[] {
  const w = words.trim().replaceAll('\\', '/').toLowerCase(), folders = [...new Set(files.flatMap((f) => { const p = f.split('/').slice(0, -1); return p.map((_, i) => p.slice(0, i + 1).join('/')) }))]
  if (!w) return files.slice(0, most).map((name) => ({ kind: 'file', name }))
  const all: { n: number; is: Named }[] = []
  for (const name of files) { const n = worthOf(name, w); if (n) all.push({ n: n - (isTest(name) ? 5 : 0), is: { kind: 'file', name } }) }
  for (const name of folders) { const n = worthOf(name, w); if (n) all.push({ n: n - 3, is: { kind: 'folder', name } }) }
  // A name has no path, so only its beginning or a part of it counts.
  for (const [file, k] of known) for (const name of k.names) { const n = worthOf(name, w); if (n >= 60) all.push({ n: n - 2 - (isTest(file) ? 5 : 0), is: { kind: 'name', name, in: file } }) }
  return all.sort((a, b) => b.n - a.n || a.is.name.length - b.is.name.length || (a.is.name < b.is.name ? -1 : 1)).slice(0, most).map((x) => x.is)
}

interface Kept { at: number; files: string[]; known: ReadonlyMap<string, Known>; scripts: string[]; changed: ReadonlyMap<string, number> }
/** Keeps the maps of folders. What was read of a file counts as long as its date and size stay the same. */
export class Maps {
  #files = new Map<string, { sign: string; known: Known }>()
  #maps = new Map<string, Kept>()
  #going = new Map<string, Promise<void>>()
  #scripts: (place: Place) => string[]
  constructor(scripts: (place: Place) => string[]) { this.#scripts = scripts }

  /** What is known now. */
  get(root: string, o: { tokens?: number; words?: string; under?: boolean } = {}): string {
    const k = this.#maps.get(root), room = o.tokens ? roomFor(o.tokens, o.under) : ROOM
    return k ? drawMap(k.files, k.known, k.scripts, room, { changed: k.changed, ...(o.words ? { words: o.words } : {}) }) : ''
  }
  /** The names of all files that are known. */
  async names(place: Place): Promise<string[]> { await this.prepare(place); return this.#maps.get(place.root)?.files ?? [] }
  /** What fits these words. Files that may hold a key are not named. */
  async find(place: Place, words: string): Promise<Named[]> {
    await this.prepare(place)
    let kept = this.#maps.get(place.root)
    if (!kept) return []
    // Nothing found: perhaps it was made a moment ago.
    if (words && kept.at < Date.now() - 1_500 && !findNamed(kept.files, kept.known, words, 1).length) { this.#maps.set(place.root, { ...kept, at: 0 }); await this.prepare(place); kept = this.#maps.get(place.root) ?? kept }
    const { files, known } = kept
    const shows = (f: string): boolean => { if (/[\u0000-\u001f`]/.test(f)) return false; try { const s = place.look(f); return s.inside && !s.secret && !s.git && !s.app } catch { return false } }
    return findNamed(files, known, words, 24).filter((x) => shows(x.in ?? x.name)).slice(0, 12)
  }
  /** Waits only a moment. A large project gets its map with a later message. */
  async prepare(place: Place, wait = WAIT_MS): Promise<void> {
    const kept = this.#maps.get(place.root)
    if (kept && Date.now() - kept.at < FRESH_MS) return
    let going = this.#going.get(place.root)
    if (!going) { going = this.#draw(place).catch((e: unknown) => { console.error('map:', String(e)) }).finally(() => this.#going.delete(place.root)); this.#going.set(place.root, going) }
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([going, new Promise<void>((r) => { timer = setTimeout(r, wait) })])
    clearTimeout(timer)
  }
  async #draw(place: Place): Promise<void> {
    const rules = await readFile(path.join(place.root, '.gitignore'), 'utf8').catch(() => ''), out = ignored(rules.slice(0, 20_000))
    const files = (await filesOf(place, undefined, MOST_FILES)).filter((f) => !out(f)), known = new Map<string, Known>(), changed = new Map<string, number>()
    for (const f of files.filter(isCode).slice(0, MOST_READ)) {
      const s = place.look(f), key = s.full
      if (!s.inside || s.secret || s.app) continue
      const is = await stat(key).catch(() => null)
      if (!is?.isFile() || is.size > LARGEST) continue
      const sign = `${is.mtimeMs} ${is.size}`, old = this.#files.get(key), now = old?.sign === sign ? old.known : await readFile(key, 'utf8').then((t) => readNames(f, t), () => null)
      if (!now) continue
      this.#files.set(key, { sign, known: now }); known.set(f, now); changed.set(f, is.mtimeMs)
    }
    this.#maps.set(place.root, { at: Date.now(), files, known, scripts: this.#scripts(place), changed })
  }
}
