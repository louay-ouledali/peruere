import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { structuredPatch } from 'diff'
import { above, named, says, type May } from './errors.ts'
import { decode } from './files.ts'
import type { Place } from './place.ts'
import type { Ran } from './run.ts'
import { smallText } from '../util/small.ts'

interface Formatter { command: string; from: string }

const MOST_S = 20, FAILS = 3, /** Lines around a change that may be set anew with it. */ NEAR = 10, /** And so many further away, such as the inside of a block that moves in. */ FAR = 25
const PRETTIER = ['.prettierrc', ...['json', 'json5', 'yml', 'yaml', 'toml', 'js', 'cjs', 'mjs', 'ts'].map((e) => `.prettierrc.${e}`), ...['js', 'cjs', 'mjs', 'ts'].map((e) => `prettier.config.${e}`)]

const inPackage = (file: string): boolean => { try { return !!(JSON.parse(smallText(file)) as { prettier?: unknown }).prettier } catch { return false } }
function prettierFolder(root: string, file: string): string | null {
  for (let at = above(root, file, [...PRETTIER, 'package.json']); at; at = at === root ? null : above(root, at, [...PRETTIER, 'package.json'])) if (PRETTIER.some((n) => existsSync(path.join(at!, n))) || inPackage(path.join(at, 'package.json'))) return at
  return null
}
function edition(root: string, from: string): string {
  const read = (folder: string): string => smallText(path.join(folder, 'Cargo.toml')), find = (t: string): string | undefined => /^\s*edition\s*=\s*"(20\d\d)"/m.exec(t)?.[1]
  const own = read(from), top = /^\s*edition(?:\.workspace\s*=|\s*=\s*\{\s*workspace)/m.test(own) && from !== root ? above(root, from, ['Cargo.toml']) : null
  return find(own) ?? (top && find(read(top))) ?? '2015'
}

/** The formatter this project has set up and installed, or the one that belongs to the language. Only for this one file. */
export function formatterFor(root: string, file: string): Formatter | null {
  const ending = path.extname(file).slice(1).toLowerCase(), of = (from: string | null, words: (name: string) => string): Formatter | null => { const name = from && named(from, file); return from && name ? { command: words(name), from } : null }
  const has = (from: string, what: string): boolean => above(root, path.join(from, 'x'), [`node_modules/${what}/package.json`]) !== null
  if (/^([cm]?[jt]s|[jt]sx|jsonc?|css|graphql|gql)$/.test(ending)) {
    const from = above(root, file, ['biome.json', 'biome.jsonc'])
    if (from && has(from, '@biomejs/biome') && !['biome.json', 'biome.jsonc'].some((n) => says(path.join(from, n), /"formatter"\s*:\s*\{[^{}]*"enabled"\s*:\s*false/))) return of(from, (n) => `npx biome format --write ${n}`)
  }
  if (/^([cm]?[jt]s|[jt]sx|json|json5|jsonc|css|scss|less|html|vue|md|mdx|ya?ml|graphql|gql)$/.test(ending)) { const from = prettierFolder(root, file); return from && has(from, 'prettier') ? of(from, (n) => `npx prettier --write ${n}`) : null }
  if (ending === 'py' || ending === 'pyi') {
    const from = above(root, file, ['pyproject.toml', 'ruff.toml', '.ruff.toml'])
    if (!from) return null
    // Many projects use Ruff only for finding faults. That says nothing about how their lines are set.
    const at = (n: string): string => path.join(from, n), ruff = says(at('pyproject.toml'), /^\s*\[tool\.ruff\.format\]/m) || ['ruff.toml', '.ruff.toml'].some((n) => says(at(n), /^\s*\[format\]/m)) || says(at('.pre-commit-config.yaml'), /\bid:\s*ruff-format\b/)
    return ruff ? of(from, (n) => `ruff format ${n}`) : says(at('pyproject.toml'), /^\s*\[tool\.black\]/m) ? of(from, (n) => `black -q ${n}`) : null
  }
  if (ending === 'go') return of(above(root, file, ['go.mod']), (n) => `gofmt -w ${n}`)
  // rustfmt follows "mod name;" into other files, and those nobody touched.
  if (ending === 'rs') { const from = above(root, file, ['Cargo.toml']); return from && !says(file, /^\s*(?:pub(?:\s*\([^)]*\))?\s+)?mod\s+\w+\s*;/m) ? of(from, (n) => `rustfmt --edition ${edition(root, from)} ${n}`) : null }
  if (ending === 'cs') { const from = above(root, file, ['.editorconfig']); return from && says(path.join(from, '.editorconfig'), /^\s*\[[^\]\n]*\bcs\b[^\n]*\]/m) ? of(from, (n) => `dotnet format whitespace --folder --include ${n}`) : null }
  return null
}

interface Hunk { oldStart: number; oldLines: number; newStart: number; newLines: number }
const hunks = (a: string, b: string): Hunk[] | null => (structuredPatch('a', 'b', a, b, undefined, undefined, { context: 0, timeout: 1_000 }) as { hunks: Hunk[] } | undefined)?.hunks ?? null

/** How many lines were set anew that are not near a change. One piece can hold the change and the whole file around it. */
function far(set: Hunk[], own: Hunk[]): number {
  let n = 0
  for (const h of set) for (let at = h.oldStart; at < h.oldStart + h.oldLines; at++) if (!own.some((o) => at >= o.newStart - NEAR && at < o.newStart + Math.max(1, o.newLines) + NEAR)) n++
  return n
}

/** Sets a file the AI changed the way the project does. One for each session. */
export class Tidy {
  /** Programs that aren't there or take too long, and files that weren't set this way before. */
  #left = new Set<string>()
  #fails = new Map<string, number>()
  #hinted = new Set<string>()

  /**
   * `before`: the file before the change, null when it is new. `run` starts it the way a command of the model starts.
   * When the formatter fails, or would set lines anew that have nothing to do with the change, the file stays as the AI wrote it.
   */
  async after(place: Place, file: string, before: Buffer | null, may: May, run: (command: string, from: string, seconds: number) => Promise<Ran>): Promise<{ said: string; /** The file as the AI wrote it, and as it is now. */ wrote?: string; text?: string }> {
    const f = formatterFor(place.root, file), none = { said: '' }
    if (!f) return none
    const { command, from } = f, program = `${from}\n${command.split(' ').slice(0, 2).join(' ')}`
    if (this.#left.has(program) || this.#left.has(file)) return none
    if (!may(command, from)) {
      if (this.#hinted.has(program)) return none
      this.#hinted.add(program)
      return { said: `\n[This project sets its files with \`${command}\`${from === place.root ? '' : ` in ${path.relative(place.root, from).replaceAll('\\', '/')}`}. Run it for the files you changed when the change is complete.]` }
    }
    const wrote = readFileSync(file), back = (): void => { if (!readFileSync(file).equals(wrote)) writeFileSync(file, wrote) }
    let r: Ran
    try { r = await run(command, from, MOST_S) } catch { this.#left.add(program); back(); return none }
    if (r.ended !== 'itself') { if (r.ended === 'time') this.#left.add(program); back(); return none }
    if (r.code !== 0) {
      back()
      const n = (this.#fails.get(file) ?? 0) + 1; this.#fails.set(file, n); if (n >= FAILS) this.#left.add(file)
      // Mostly the file can't be read because something in it is wrong, and then the place helps.
      return n === 1 && r.output.includes(path.basename(file)) && /\d+:\d+/.test(r.output) ? { said: `\n[\`${command}\` could not read this file, so it stays as you wrote it:\n${r.output.slice(0, 600)}]` } : none
    }
    this.#fails.delete(file)
    const now = readFileSync(file)
    if (now.equals(wrote)) return none
    const [was, mine, text] = [before && decode(before)?.text, decode(wrote)?.text, decode(now)?.text], set = mine === undefined || text === undefined ? null : hunks(mine, text), own = before === null ? [] : typeof was === 'string' && mine !== undefined ? hunks(was, mine) : null
    // A file that was never set this way would change from top to bottom, and nobody could find the real change in it.
    if (!set || !own || (before !== null && (far(set, own) > FAR || set.some((h) => !own.some((o) => h.oldStart <= o.newStart + o.newLines + NEAR && h.oldStart + h.oldLines >= o.newStart - NEAR))))) { back(); this.#left.add(file); return none }
    const all = text!.split(/\r?\n/), views = set.reduce((n, h) => n + h.newLines, 0) > 40 ? [] : set.filter((h) => h.newLines).map((h) => all.slice(h.newStart - 1, h.newStart - 1 + h.newLines).map((l, i) => `${h.newStart + i}\t${l.slice(0, 300)}`).join('\n'))
    return { wrote: mine!, text: text!, said: `\n[The app ran \`${command}\` after this change, and it set some lines anew.${views.length ? ` They now read:\n${views.join('\n...\n')}` : ' Read the file again before you change it further.'}]` }
  }
}
