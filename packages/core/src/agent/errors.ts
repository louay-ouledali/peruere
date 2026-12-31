import { existsSync } from 'node:fs'
import path from 'node:path'
import type { Place } from './place.ts'
import type { Ran } from './run.ts'
import { smallText } from '../util/small.ts'
import { Tidy } from './tidy.ts'

export interface Fault { file: string; line: number; text: string }
/** The project's own check for one file. `from`: the full path of the folder it starts in. */
export interface Check { command: string; from: string; read: (output: string) => Fault[]; /** Worth a word to the model when the user would have to be asked first. */ hint: boolean }
/** `go`: this command may run now without a question. */
export type May = (command: string, from: string) => boolean

const WAIT_MS = 10_000, MOST_S = 120, MOST = 10
/** Nothing is fetched for a check. */
export const OFFLINE = { GOPROXY: 'off', GOFLAGS: '-mod=readonly', GOTOOLCHAIN: 'local', CARGO_NET_OFFLINE: 'true', npm_config_offline: 'true', UV_OFFLINE: '1' }

const lines = (r: RegExp) => (output: string): Fault[] => output.split(/\r?\n/).flatMap((l) => { const m = r.exec(l.trim().replace(/^vet: /, '')); return m ? [{ file: m[1]!.replaceAll('\\', '/').replace(/^\.\//, ''), line: Number(m[2]), text: m[3]!.trim().slice(0, 300) }] : [] })
const TSC = lines(/^(.+?)\((\d+),\d+\): error (TS\d+: .+)$/), PLAIN = lines(/^((?:[A-Za-z]:)?[^:]+):(\d+)(?::\d+)?: (?!warning|note)(.+)$/)
/** node says the place first, then the line itself, and at the end what is wrong. */
const NODE = (output: string): Fault[] => { const at = /^(.+):(\d+)\r?$/m.exec(output), why = /^SyntaxError: .+$/m.exec(output); return at && why ? [{ file: path.win32.basename(at[1]!), line: Number(at[2]), text: why[0] }] : [] }

/** The nearest folder above this file that holds one of these, not further up than the project. */
export function above(root: string, file: string, names: string[]): string | null {
  for (let at = path.dirname(file); ; at = path.dirname(at)) {
    if (names.some((n) => existsSync(path.join(at, n)))) return at
    if (at === root || path.dirname(at) === at || !at.startsWith(root)) return null
  }
}
export const says = (file: string, word: RegExp): boolean => word.test(smallText(file))

const insideOf = (from: string, file: string): string => path.relative(from, file).replaceAll('\\', '/')
/** The name of a file for a command. One with signs that mean something to a shell is not worth the trouble. */
export const named = (from: string, file: string): string | null => { const n = insideOf(from, file); return /^[\p{L}\p{N}_./ @+-]+$/u.test(n) && !n.startsWith('-') ? `"${n}"` : null }

/** Only what the project itself has set up, and only with programs that are there. */
export function checkFor(root: string, file: string): Check | null {
  const ending = path.extname(file).toLowerCase()
  if (/\.(ts|tsx|mts|cts)$/.test(ending)) { const from = above(root, file, ['tsconfig.json']); return from && above(root, path.join(from, 'x'), ['node_modules/typescript/package.json']) ? { command: 'npx tsc --noEmit --pretty false', from, read: TSC, hint: true } : null }
  if (/\.(js|mjs|cjs)$/.test(ending)) { const name = named(root, file); return name ? { command: `node --check ${name}`, from: root, read: NODE, hint: false } : null }
  if (ending === '.py') {
    const from = above(root, file, ['pyproject.toml', 'ruff.toml', '.ruff.toml', 'mypy.ini']), name = from && named(from, file)
    if (!from || !name) return null
    if (existsSync(path.join(from, 'ruff.toml')) || existsSync(path.join(from, '.ruff.toml')) || says(path.join(from, 'pyproject.toml'), /\[tool\.ruff/)) return { command: `ruff check --output-format concise ${name}`, from, read: PLAIN, hint: true }
    return existsSync(path.join(from, 'mypy.ini')) || says(path.join(from, 'pyproject.toml'), /\[tool\.mypy/) ? { command: `mypy ${name}`, from, read: (o) => PLAIN(o).filter((f) => f.text.startsWith('error')), hint: true } : null
  }
  if (ending === '.go') { const from = above(root, file, ['go.mod']), at = from && path.posix.dirname(insideOf(from, file)); return from && /^[\w./-]+$/.test(at!) ? { command: `go vet ./${at === '.' ? '' : at}`.replace(/\/$/, ''), from, read: PLAIN, hint: true } : null }
  if (ending === '.rs') { const from = above(root, file, ['Cargo.toml']); return from ? { command: 'cargo check --offline --message-format short', from, read: (o) => PLAIN(o).filter((f) => f.text.startsWith('error')), hint: true } : null }
  return null
}

interface Running { abort: AbortController; done: Promise<string> }
/** Runs the check of the project after each change of a file, and tells the model only what is new. One for each session. */
export class Errors {
  /** The formatter of the project, which runs before the check. */
  readonly tidy = new Tidy()
  /** What the last run found, without the lines, because these move. */
  #last = new Map<string, Set<string>>()
  #told = new Set<string>()
  #touched = new Set<string>()
  #hinted = new Set<string>()
  /** It isn't installed, or it says things nobody can read. */
  #useless = new Set<string>()
  #running = new Map<string, Running>()
  #late: string[] = []
  #wait: number
  constructor(wait = WAIT_MS) { this.#wait = wait }

  /** What came in after nobody waited any more. */
  late(): string { return this.#late.splice(0).join('') }

  /** `run` starts it the way a command of the model starts. */
  async after(place: Place, file: string, may: May, run: (command: string, from: string, seconds: number, signal: AbortSignal) => Promise<Ran>, signal: AbortSignal): Promise<string> {
    const check = checkFor(place.root, file)
    if (!check) return ''
    const { command, from } = check, key = `${from}\n${command}`
    this.#touched.add(file)
    if (this.#useless.has(key)) return ''
    if (!may(command, from)) {
      if (!check.hint || this.#hinted.has(key)) return ''
      this.#hinted.add(key)
      return `\n[This project can check your changes with \`${command}\`${from === place.root ? '' : ` in ${path.relative(place.root, from).replaceAll('\\', '/')}`}. Run it when the change is complete.]`
    }
    // Only the newest state counts.
    this.#running.get(key)?.abort.abort()
    const abort = new AbortController(), mine: Running = { abort, done: Promise.resolve('') }
    let waits = true
    mine.done = run(command, from, MOST_S, AbortSignal.any([signal, abort.signal])).then((r) => {
      if (r.ended !== 'itself' || abort.signal.aborted) { if (r.ended === 'time') this.#useless.add(key); return '' }
      const faults = check.read(r.output)
      if (!faults.length && r.code !== 0) { this.#useless.add(key); return '' }
      return this.#news(key, command, from, faults)
    }, () => { this.#useless.add(key); return '' }).then((said) => { if (this.#running.get(key) === mine) this.#running.delete(key); if (!waits && said) this.#late.push(said); return said })
    this.#running.set(key, mine)
    let timer: ReturnType<typeof setTimeout> | undefined
    const said = await Promise.race([mine.done, new Promise<null>((r) => { timer = setTimeout(() => { waits = false; r(null) }, this.#wait) })])
    clearTimeout(timer)
    return said ?? ''
  }

  #news(key: string, command: string, from: string, faults: Fault[]): string {
    const name = (f: Fault): string => `${f.file} ${f.text}`, before = this.#last.get(key), now = new Set(faults.map(name))
    this.#last.set(key, now)
    const own = (f: Fault): boolean => this.#touched.has(path.resolve(from, f.file)) || [...this.#touched].some((t) => path.basename(t) === f.file)
    // The first time nobody knows what was wrong already. What stands in changed files is told, the rest is counted.
    const fresh = faults.filter((f) => (before ? !before.has(name(f)) : own(f))), others = before ? 0 : faults.length - fresh.length
    const had = this.#told.has(key)
    if (!fresh.length) { if (had && !now.size) { this.#told.delete(key); return `\n[The app ran \`${command}\` again: no errors any more.]` } return '' }
    this.#told.add(key)
    return `\n[The app ran \`${command}\` after this change. New errors:\n${fresh.slice(0, MOST).map((f) => `${f.file}:${f.line} ${f.text}`).join('\n')}${fresh.length > MOST ? `\nand ${fresh.length - MOST} more` : ''}${others ? `\nThere are ${others} errors in files you did not change. They may have been there before.` : ''}\nIf more changes belong to this one, make them first.]`
  }
}
