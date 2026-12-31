import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { filesOf } from '../plan/files.ts'
import { show } from './files.ts'
import type { Verdict } from './command.ts'
import { weigh } from './gate.ts'
import type { Place } from './place.ts'
import { shell } from './run.ts'
import { asking, typescriptFor, type Knows, type Named, type Spot, type Trouble, type TypeScript } from './server.ts'
import { define, type Tool } from './tool.ts'

/** What the code of a project means, from the TypeScript the project has installed. Where there is none, the tool isn't named to the model. */
export const CODE = 'code'
export const SCRIPT = /\.[cm]?[jt]sx?$/i, WORD = /^[\p{L}_$][\p{L}\p{N}_$]*$/u
const MOST_FILES = 4_000, LARGEST = 500_000, MOST_OPEN = 40, MOST_LINES = 100, SECONDS = 60
/** It runs a program of the project, so it is judged like the type check of the same project. */
const CHECK = 'npx tsc --noEmit --pretty false'

/** Whether the project has its own TypeScript, at the top or in one of its parts. */
export function knowsCode(root: string): boolean {
  if (typescriptFor(root, root)) return true
  const parts = (at: string): string[] => { try { return readdirSync(at, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').slice(0, 30).map((e) => path.join(at, e.name)) } catch { return [] } }
  const first = parts(root)
  return [...first, ...first.filter((f) => /^(packages|apps|libs|services)$/i.test(path.basename(f))).flatMap(parts)].some((f) => typescriptFor(root, f) !== null)
}

/** How surely a line is the place where a name is made. 0: only a word in a comment. */
export function weight(line: string, name: string): number {
  const n = `#?${name.replaceAll('$', '\\$')}(?![\\p{L}\\p{N}_$])`, t = line.trim()
  if (/^(\/\/|\*|\/\*)/.test(t)) return 0
  if (new RegExp(`^(?:export\\s+)?(?:default\\s+)?(?:declare\\s+)?(?:abstract\\s+|async\\s+|const\\s+(?=enum))*(?:function\\*?|class|interface|type|enum|const|let|var|namespace|module)\\s+${n}`, 'u').test(t)) return /^\s/.test(line) ? 3 : 4
  return new RegExp(`^(?:(?:public|private|protected|static|async|readonly|override|abstract|get|set)\\s+)*\\*?${n}\\s*[?!]?\\s*(?:[(:<]|=(?!=))`, 'u').test(t) && !/;\s*$|^\S+\([^)]*\)$/.test(t) ? 2 : 1
}
export interface Hit extends Spot { weight: number }
/** All lines with this word, the likeliest place of its making first. */
export async function hits(place: Place, name: string, owner: string | null, signal: AbortSignal): Promise<Hit[]> {
  const find = new RegExp(`(?<![\\p{L}\\p{N}_$])${name.replaceAll('$', '\\$')}(?![\\p{L}\\p{N}_$])`, 'gu'), own = owner && new RegExp(`\\b(?:class|interface|enum|namespace|const)\\s+${owner.replaceAll('$', '\\$')}(?![\\w$])`), out: Hit[] = []
  for (const f of await filesOf(place, (n) => SCRIPT.test(n), MOST_FILES)) {
    if (signal.aborted) throw new Error('Stopped.')
    const s = place.look(f)
    if (!s.inside || s.secret || s.app) continue
    let text: string
    try { if (statSync(s.full).size > LARGEST) continue; text = readFileSync(s.full, 'utf8') } catch { continue }
    if (!text.includes(name)) continue
    const more = own ? (own.test(text) ? 10 : 0) : 0
    for (const [i, l] of text.replace(/^\ufeff/, '').split(/\r?\n/).entries()) if (l.length < 5_000) for (const m of l.matchAll(find)) out.push({ file: s.full, line: i + 1, col: m.index + 1, weight: weight(l, name) ? weight(l, name) + more : 0 })
  }
  return out.sort((a, b) => b.weight - a.weight)
}
/** Files that make it know all parts of the project in which the word stands: one for each part with settings of its own. */
function toOpen(root: string, all: Hit[]): string[] {
  const seen = new Set<string>(), out: string[] = []
  for (const file of new Set(all.map((h) => h.file))) {
    let at: string | null = path.dirname(file)
    while (at && !['tsconfig.json', 'jsconfig.json'].some((n) => is(path.join(at!, n)))) at = at === root || path.dirname(at) === at ? null : path.dirname(at)
    if (at && seen.has(at)) continue
    if (at) seen.add(at)
    out.push(file)
    if (out.length >= MOST_OPEN) break
  }
  return out
}
/** What it has to open so that it finds all uses of what stands at `from`. */
export const filesFor = (root: string, from: Spot, all: Hit[], ts: TypeScript): string[] => [from.file, ...toOpen(root, all).filter((f) => f !== from.file)].filter((f) => typescriptFor(root, path.dirname(f))?.program === ts.program)
const is = (file: string): boolean => { try { return statSync(file).isFile() } catch { return false } }

/** Places as "file:line: text", so they read like the results of a search. */
function lines(place: Place, spots: Spot[]): { shown: string[]; files: number } {
  const texts = new Map<string, string[] | null>(), seen = new Set<string>(), out: { file: string; line: number; text: string }[] = []
  for (const s of spots) {
    const l = place.look(s.file), key = `${l.full}:${s.line}`
    if (seen.has(key)) continue
    seen.add(key)
    if (!texts.has(l.full)) { try { texts.set(l.full, l.inside && !l.secret && !l.app ? readFileSync(l.full, 'utf8').split(/\r?\n/) : null) } catch { texts.set(l.full, null) } }
    out.push({ file: l.shown, line: s.line, text: texts.get(l.full)?.[s.line - 1]?.trim().slice(0, 240) ?? '' })
  }
  out.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1))
  return { shown: out.map((o) => `${o.file}:${o.line}: ${o.text}`), files: new Set(out.map((o) => o.file)).size }
}

/** How risky it is to ask the TypeScript of the project. */
export function verdictOf(place: Place, name?: string): Verdict {
  let from = place.root
  try { if (name) from = typescriptFor(place.root, path.dirname(place.look(name).full))?.from ?? from } catch { /* the call itself says what is wrong */ }
  return weigh({ tool: 'run_command', command: CHECK, from }, place, shell().kind)
}
interface Asked { do: 'definition' | 'uses' | 'names' | 'faults'; name?: string; path?: string; line?: number }
export type Ask = <T>(ts: TypeScript, root: string, seconds: number, signal: AbortSignal, question: (k: Knows) => Promise<T>) => Promise<T>
export async function look(i: Asked, place: Place, signal: AbortSignal, ask: Ask = asking): Promise<string> {
  const { root } = place, s = i.path === undefined ? null : place.look(i.path)
  if (s && (!s.inside || s.secret || s.app)) throw new Error('This file can\'t be looked at with this tool.')
  if (s && !is(s.full)) throw new Error('This file was not found.')
  if (i.do === 'names' || i.do === 'faults') {
    if (!s || !SCRIPT.test(s.full)) throw new Error('Say with path which JavaScript or TypeScript file you mean.')
    const ts = typescriptFor(root, path.dirname(s.full))
    if (!ts) throw new Error(NONE)
    if (i.do === 'names') {
      const all = await ask(ts, root, SECONDS, signal, (k): Promise<Named[]> => { k.open(s.full); return k.names(s.full) })
      return all.length ? [...all.slice(0, 200).map((n) => `${s.shown}:${n.line}: ${'  '.repeat(n.depth)}${n.kind ? `${n.kind} ` : ''}${n.name}`), ...(all.length > 200 ? [`[${all.length - 200} more.]`] : [])].join('\n') : 'Nothing is named in this file.'
    }
    const all = await ask(ts, root, SECONDS, signal, (k): Promise<Trouble[]> => { k.open(s.full); return k.faults(s.full) })
    return all.length ? [...all.slice(0, 40).map((f) => `${s.shown}:${f.line}: ${f.text.slice(0, 500)}`), ...(all.length > 40 ? [`[${all.length - 40} more.]`] : [])].join('\n') : `No errors in ${s.shown}. Other files were not looked at.`
  }
  // "Hands.use" and "use()" mean the name use.
  const parts = (i.name ?? '').trim().replace(/\(.*$/s, '').split(/[.#]|::/).filter(Boolean), name = parts.at(-1) ?? '', owner = parts.length > 1 && WORD.test(parts.at(-2)!) && parts.at(-2) !== 'this' ? parts.at(-2)! : null
  if (!WORD.test(name)) throw new Error('Say with name which one you mean, one name such as readFile.')
  const all = await hits(place, name, owner, signal), here = all.filter((h) => (!s || h.file === s.full) && (i.line === undefined || h.line === i.line)), from = here[0]
  if (!from) throw new Error(all.length ? `${name} doesn't stand there. It stands in ${all[0]!.file === s?.full ? `line ${all[0]!.line}` : `${place.look(all[0]!.file).shown}:${all[0]!.line}`}.` : `${name} stands in no JavaScript or TypeScript file of this project.`)
  const ts = typescriptFor(root, path.dirname(from.file))
  if (!ts) throw new Error(NONE)
  if (i.do === 'definition') {
    const at = await ask(ts, root, SECONDS, signal, (k) => { k.open(from.file); return k.definition(from) }), where = at.length ? at.slice(0, 5) : [from]
    const first = place.look(where[0]!.file), body = first.inside && !first.secret && !first.app ? show(readFileSync(first.full, 'utf8'), where[0]!.line, 14, 2_000).replace(/\n?\[Lines [^\n]*$/, '') : ''
    // The same name can be made in several places, and only the likeliest was followed.
    const others = lines(place, all.filter((h) => h.weight % 10 >= 3 && !where.some((w) => path.relative(w.file, h.file) === '' && w.line === h.line))).shown.slice(0, 5)
    return `${lines(place, where).shown.join('\n')}${body ? `\n\n${body}` : ''}${others.length && !s ? `\n\n[The same name is also made here. Say path if you mean one of these:\n${others.join('\n')}]` : ''}`
  }
  const files = filesFor(root, from, all, ts)
  const got = await ask(ts, root, SECONDS, signal, (k) => { for (const f of files) k.open(f); return k.uses(from) }), { shown, files: n } = lines(place, got)
  if (!shown.length) throw new Error(`No use of ${name} was found. Search for it with search_files.`)
  const reached = new Set(got.map((g) => place.look(g.file).full)), rest = [...new Set(all.map((h) => h.file))].filter((f) => !reached.has(f)).map((f) => place.look(f).shown)
  return `${name} stands in ${shown.length} ${shown.length === 1 ? 'line' : 'lines'} of ${n} ${n === 1 ? 'file' : 'files'}, with the place where it is made:\n${shown.slice(0, MOST_LINES).join('\n')}${shown.length > MOST_LINES ? `\n[${shown.length - MOST_LINES} more.]` : ''}${rest.length ? `\n[The word also stands in ${rest.slice(0, 8).join(', ')}${rest.length > 8 ? ` and ${rest.length - 8} more` : ''}. There it means something else, or TypeScript doesn't know those files.]` : ''}`
}
const NONE = 'This part of the project has no TypeScript of its own installed, so use search_files.'

const LINE: Record<Asked['do'], (i: Asked) => string> = { definition: (i) => `Look where ${i.name ?? 'a name'} is made`, uses: (i) => `Look who uses ${i.name ?? 'a name'}`, names: (i) => `Look what is in ${i.path ?? 'a file'}`, faults: (i) => `Look for errors in ${i.path ?? 'a file'}` }
export const CODE_TOOLS: Record<string, Tool> = {
  [CODE]: define({
    about: 'Knows the JavaScript and TypeScript of the project, better than a search. definition: where a name is made. uses: every place that uses it, so look before you change or rename it. names: what a file holds. faults: its type errors.',
    input: z.object({ do: z.enum(['definition', 'uses', 'names', 'faults']), name: z.string().max(200).optional().describe('For definition and uses'), path: z.string().max(4_000).optional().describe('File'), line: z.number().int().min(1).optional() }),
    free: true, wish: () => ({}), line: (i) => LINE[i.do](i).slice(0, 200),
    plan: async (i, { place }) => {
      const line = LINE[i.do](i).slice(0, 200), read = { risk: 'read' as const, runs: false, why: null, keys: [] }
      if (!place) return { line, verdict: read, no: 'This chat has no folder, so there is no code to look at.' }
      return { line, verdict: verdictOf(place, i.path), reads: true }
    },
    run: (i, d) => look(i, d.place, d.signal),
  }),
}
