import { existsSync } from 'node:fs'
import path from 'node:path'
import type { ProjectCheck, Until, UntilEnd, UntilState } from '@app/shared'
import type { Place } from '../agent/place.ts'
import { scriptsOf } from '../plan/files.ts'
import { smallText } from '../util/small.ts'
import { counted, kindOfCommand } from './words.ts'

/** The faults in an output without what differs from run to run, so two of them can be compared. */
export function faultOf(output: string): string {
  const lines = output.split('\n').map((l) => l.trim()).filter(Boolean), bad = lines.filter((l) => /\b(?:error|errors|fail|fails|failed|failure|exception|expected|received|assert\w*|cannot|undefined|not ok)\b|[✗✘×❌]/i.test(l))
  const c = counted(output), plain = (l: string): string => l.replace(/\b\d+(?:[.,]\d+)?\s*(?:ms|s|sec|seconds|min)\b/gi, '#').replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b|\d{4}-\d{2}-\d{2}\S*/g, '#').replace(/0x[0-9a-f]+|\b[0-9a-f]{12,}\b/gi, '#')
  return `${c ? `${c.passed}/${c.all}\n` : ''}${(bad.length ? bad : lines.slice(-20)).slice(0, 60).map(plain).join('\n')}`
}

/** Keeps the count of one answer. It decides when enough is enough, never whether something is right: that says only the check. */
export class Rounds {
  readonly #u: Until
  #round = 0
  #fault: string | null = null
  #passed: UntilState['passed']
  #from: number
  #now: () => number
  constructor(u: Until, now: () => number = Date.now) { this.#u = u; this.#now = now; this.#from = now() }
  get late(): boolean { return this.#now() - this.#from >= this.#u.minutes * 60_000 }
  get check(): string { return this.#u.check ?? '' }
  get asked(): boolean { return !!this.#u.asked }
  #points: UntilState['points']
  state(end?: UntilEnd, touched: string[] = []): UntilState { return { ...this.#u, round: this.#round, ...(end ? { end } : {}), ...(this.#passed ? { passed: this.#passed } : {}), ...(this.#points ? { points: this.#points } : {}), ...(touched.length ? { touched } : {}) } }
  /** What follows from a check. null: it goes on. */
  heard({ ok, refused, output }: { ok: boolean; refused: boolean; output: string }): UntilEnd | null {
    if (refused) return 'refused'
    this.#round++
    const c = counted(output), fault = faultOf(output), same = fault === this.#fault
    if (c) this.#passed = c; else this.#passed = undefined
    this.#fault = fault
    return ok ? 'right' : same ? 'circles' : this.#round >= this.#u.rounds ? 'rounds' : this.late ? 'time' : null
  }
  /** What follows from holding the work against what was asked. A check that passed counted the round already. */
  found(points: { text: string; state: string }[], unread?: true): UntilEnd | null {
    const missing = points.filter((p) => p.state === 'missing')
    this.#points = { all: points.length, missing: missing.length, unsure: points.filter((p) => p.state === 'unsure').length, ...(unread ? { unread } : {}) }
    if (!this.#u.check) this.#round++
    if (!missing.length) return 'right'
    const fault = `asked\n${missing.map((p) => p.text).join('\n')}`, same = fault === this.#fault
    this.#fault = fault
    return same ? 'circles' : this.#round >= this.#u.rounds ? 'rounds' : this.late ? 'time' : null
  }
  missingNote(points: { text: string; quote: string; state: string }[]): string {
    return `(From the app, not from the user: you said that you are done, so the app held your changes against what was asked.\n${points.filter((p) => p.state === 'missing').map((p) => `Not there yet: ${p.text}, asked as "${p.quote}".`).join('\n')}\nDo what is missing and say when it is done. If it can't be done, say so and why.)`
  }
  /** For the model, with its next step. `output` only where it doesn't see the run itself. */
  note(output?: string): string {
    return `(From the app, not from the user: you said that you are done, so the app ran the check the user set, \`${this.check.replaceAll('\n', '; ')}\`, and it failed. That was check ${this.#round} of ${this.#u.rounds}.${output === undefined ? ' What it printed stands above.' : output ? `\nIt printed:\n${output.slice(-1_600)}` : ''}\nFind the cause, repair it, and say when it is done. Don't change the check or a test only to make it pass. If it can't be done, or the test itself is wrong, say so and why.)`
  }
}
/** What the model hears before its last words, when a limit ended it. */
export const LAST: Record<Exclude<UntilEnd, 'right' | 'ended'>, string> = {
  rounds: 'The check the user set still fails, and the number of tries they allowed is used up. So the job is not finished. Say that first.', time: 'The check the user set still fails, and the time they allowed is over. So the job is not finished. Say that first.',
  circles: 'The check the user set failed twice in a row with the same fault, so your last changes did not reach the cause. The job is not finished. Say that first, then what the fault is and what you believe is behind it.', refused: 'The check the user set was not allowed to run, so nobody knows whether it is right. Say that.',
}

export const LAST_ASKED = 'Not everything that was asked for is in your changes, and no tries or no time are left, or nothing changed since the last look. So the job is not finished. Say that first, and what is missing.'

const read = (file: string): string => smallText(file)
/** What the project itself has set up. Nothing is run to find out. */
export function checksOf(place: Place): ProjectCheck[] {
  const has = (n: string): boolean => existsSync(path.join(place.root, n)), out: ProjectCheck[] = [], add = (command: string, kind: ProjectCheck['kind']): void => { if (!out.some((c) => c.command === command)) out.push({ command, kind }) }
  const scripts = scriptsOf(place), by = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm'
  for (const [name, body] of Object.entries(scripts)) {
    // A name is put into a command, so only plain ones are offered. What npm writes into a new project tests nothing.
    if (!/^[\w][\w:.-]*$/.test(name) || /no test specified/.test(body) || /watch|--ui\b|:fix|:update|serve|\bdev\b/i.test(`${name} ${body}`)) continue
    const kind = /^(test|tests|unit)$|^test:/i.test(name) ? 'tests' : /^(type-?check|types|tsc|check:types)$/i.test(name) ? 'types' : /^build$/i.test(name) ? 'build' : /^lint$/i.test(name) ? 'style' : /^check$/i.test(name) ? (['types', 'style', 'build'] as const).find((k) => k === kindOfCommand(body)) ?? 'tests' : null
    if (kind) add(name === 'test' && by !== 'bun' ? `${by} test` : `${by} run ${name}`, kind)
  }
  if (!out.some((c) => c.kind === 'types') && has('tsconfig.json') && has('node_modules/typescript')) add('npx tsc --noEmit', 'types')
  if (has('pytest.ini') || has('conftest.py') || /\bpytest\b/.test(read(path.join(place.root, 'pyproject.toml')))) add('python -m pytest', 'tests')
  if (has('Cargo.toml')) add('cargo test', 'tests')
  if (has('go.mod')) add('go test ./...', 'tests')
  const rank = { tests: 0, types: 1, build: 2, style: 3 }
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.command.length - b.command.length).slice(0, 8)
}
