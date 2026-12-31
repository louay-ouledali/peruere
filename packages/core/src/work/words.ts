import type { Message, Step, ToolCall } from '@app/shared'

/** Says in a few words what an answer does right now. It looks only at the calls, so a model can't make it sound better than it is. */

export type Kind = 'tests' | 'types' | 'build' | 'style' | 'install' | 'other'
const RUNNER = '(?:(?:npm|pnpm|yarn|bun|deno)(?: run| task)?|npx|pnpm exec|bunx|uv run|poetry run|python3?(?:\\.exe)? -m|\\.?[\\\\/]?gradlew?(?:\\.bat)?|mvn|dotnet|cargo|go|make|node|php|ruby|bundle exec)'
const KINDS: [Kind, RegExp][] = [
  ['install', new RegExp(`(?:^|[;&|]\\s*)(?:(?:npm|pnpm|yarn|bun) (?:i|install|ci|add)\\b|(?:python3? -m )?pip3? install\\b|uv (?:sync|add|pip)\\b|cargo (?:fetch|add)\\b|dotnet restore\\b|composer install\\b|bundle install\\b)`, 'i')],
  ['types', /\b(?:tsc|vue-tsc|mypy|pyright|cargo check|go vet)\b|\b(?:run )?type-?check\b/i],
  ['tests', new RegExp(`\\b(?:vitest|jest|mocha|pytest|unittest|phpunit|rspec|ctest|playwright test)\\b|${RUNNER} (?:--test\\b|(?:run )?test(?:s|:[\\w-]+)?\\b)|\\bnode\\b[^;&|]* --test\\b`, 'i')],
  ['style', /\b(?:eslint|prettier|biome|ruff|black|clippy|rustfmt|gofmt)\b|\b(?:run )?lint\b/i],
  ['build', new RegExp(`${RUNNER} (?:run )?(?:build|compile\\w*|assemble\\w*|package|publish)\\b|\\b(?:vite|webpack|esbuild|cmake|msbuild)\\b|^make$`, 'i')],
]
export const kindOfCommand = (command: string): Kind => KINDS.find(([, r]) => r.test(command.trim()))?.[0] ?? 'other'
/** Nothing in the line can hide a failure. */
export const open = (command: string): boolean => !/\|\||[|;\n]|--passWithNoTests|&\s*$/.test(command.replace(/2>&1/g, ''))
/** Only these say something about whether work is right. */
export const proves = (command: string): boolean => ['tests', 'types', 'build'].includes(kindOfCommand(command)) && open(command)

const COUNTS: ((t: string) => [passed: number, failed: number] | null)[] = [
  // Vitest and Jest: "Tests  1 failed | 13 passed (14)", "Tests: 1 failed, 13 passed, 14 total"
  (t) => { const l = /^\s*Tests:?\s+(.*\d+ (?:passed|failed).*)$/m.exec(t)?.[1]; return l ? [num(/(\d+) passed/.exec(l)), num(/(\d+) failed/.exec(l))] : null },
  // pytest: "== 1 failed, 13 passed in 0.12s =="
  (t) => { const l = /^=*\s*((?:\d+ \w+,? ?)+) in [\d.]+s/m.exec(t)?.[1]; return l && /passed|failed|error/.test(l) ? [num(/(\d+) passed/.exec(l)), num(/(\d+) failed/.exec(l)) + num(/(\d+) errors?/.exec(l))] : null },
  // cargo, one line for each part
  (t) => { const all = [...t.matchAll(/test result: \w+\. (\d+) passed; (\d+) failed/g)]; return all.length ? [sum(all, 1), sum(all, 2)] : null },
  // Node's own: "# pass 13", "ℹ fail 1"
  (t) => { const p = /^(?:#|ℹ) pass (\d+)$/m.exec(t), f = /^(?:#|ℹ) fail (\d+)$/m.exec(t); return p && f ? [num(p), num(f)] : null },
  // Mocha
  (t) => { const p = /^\s*(\d+) passing\b/m.exec(t); return p ? [num(p), num(/^\s*(\d+) failing\b/m.exec(t))] : null },
  // dotnet: "Failed: 1, Passed: 13"
  (t) => { const m = /Failed:\s*(\d+),\s*Passed:\s*(\d+)/.exec(t); return m ? [Number(m[2]), Number(m[1])] : null },
]
const num = (m: RegExpExecArray | null): number => Number(m?.[1] ?? 0)
const sum = (all: RegExpExecArray[], at: number): number => all.reduce((n, m) => n + Number(m[at]), 0)
/** How many tests passed, when the output says so. The end of it counts, because long ones are cut in the middle. */
export function counted(output: string): { passed: number; all: number } | null {
  const end = output.slice(-6_000)
  for (const read of COUNTS) { const c = read(end); if (c && c[0] + c[1] > 0) return { passed: c[0], all: c[0] + c[1] } }
  return null
}

const TIMES = ['', '', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth']
const RUNS: Record<Kind, string> = { tests: 'Runs the tests', types: 'Checks the types', build: 'Builds it', style: 'Checks the style', install: 'Installs what it needs', other: 'Runs a command' }
const field = (c: Pick<ToolCall, 'input'>, name: string): string => { const v = (c.input as Record<string, unknown> | null)?.[name]; return typeof v === 'string' ? v : '' }
const short = (path: string): string => { const n = path.replaceAll('\\', '/').split('/').filter(Boolean).at(-1) ?? ''; return n.length > 40 ? `${n.slice(0, 39)}…` : n }
const few = (n: number, one: string, more: string): string => (n === 1 ? one : `${n} ${more}`)

/** What calls of one tool mean, one way of saying it for each. */
const SAYS: Record<string, (calls: ToolCall[]) => string> = {
  read_file: (c) => `Reads ${few(files(c), short(field(c[0]!, 'path')) || 'a file', 'files')}`,
  read_document: (c) => `Reads ${few(files(c), 'a document', 'documents')}`,
  list_files: () => 'Looks through the folder', search_files: () => 'Searches the files', code: () => 'Looks through the code',
  edit_file: (c) => `Changes ${few(files(c), short(field(c[0]!, 'path')) || 'a file', 'files')}`,
  write_file: (c) => `Writes ${few(files(c), short(field(c[0]!, 'path')) || 'a file', 'files')}`,
  servers: () => 'Looks after a server', ask_helper: () => 'Has a helper look something up', give_work: () => 'Gives out work',
  search: () => 'Searches the web', read_page: (c) => `Reads ${few(c.length, 'a page', 'pages')}`, github: () => 'Works with GitHub',
  make_file: () => 'Makes a file for you', make_chart: () => 'Draws a chart', make_pictures: () => 'Draws pictures', hand_out: () => 'Hands you a file',
  look: () => 'Looks at the screen', open: () => 'Opens a page', open_tabs: () => 'Looks at the open pages', close_tab: () => 'Closes a page', download: () => 'Downloads a file',
  press: () => 'Presses a button', click_at: () => 'Presses a button', type: () => 'Types something', keys: () => 'Presses keys', scroll: () => 'Scrolls', wait: () => 'Waits for the page', hand_over: () => 'Waits for you', picture: () => 'Looks at a picture',
}
const files = (calls: ToolCall[]): number => new Set(calls.map((c) => field(c, 'path'))).size
const callsOf = (steps: Step[]): ToolCall[] => steps.flatMap((s) => s.calls)

/** Which time this kind of command runs. It only counts as another try when something was changed in between. */
function tryOf(all: ToolCall[], now: ToolCall): number {
  const kind = kindOfCommand(field(now, 'command'))
  let n = 0, changed = true
  for (const c of all) {
    if (c.tool === 'edit_file' || c.tool === 'write_file') { if (c.state === 'done') changed = true } else if (c.tool === 'run_command' && kindOfCommand(field(c, 'command')) === kind && (c.state !== 'waiting' || c === now) && changed) { n++; changed = false }
    if (c === now) break
  }
  return Math.max(1, n)
}
function ran(all: ToolCall[], c: ToolCall): string {
  const kind = kindOfCommand(field(c, 'command')), n = kind === 'other' || kind === 'install' ? 1 : tryOf(all, c)
  return `${RUNS[kind]}${n > 1 ? `, ${TIMES[n] ? `${TIMES[n]} try` : `try ${n}`}` : ''}`
}
/** The result of the last tests, as long as nothing was changed since. */
function result(all: ToolCall[]): string {
  for (const c of [...all].reverse()) {
    if ((c.tool === 'edit_file' || c.tool === 'write_file') && c.state === 'done') return ''
    if (c.tool !== 'run_command' || (c.state !== 'done' && c.state !== 'failed') || kindOfCommand(field(c, 'command')) !== 'tests') continue
    const n = counted(c.output ?? '')
    return n ? `${n.passed} of ${n.all} pass` : c.state === 'done' ? 'The tests pass' : 'The tests fail'
  }
  return ''
}

/** What this answer does now. '' when it has not begun with anything. */
export function doing(m: Pick<Message, 'steps' | 'state'>): string {
  if (m.state !== 'streaming') return ''
  const steps = m.steps ?? [], all = callsOf(steps), here = steps.at(-1)?.calls.filter((c) => c.tool !== 'tasks') ?? []
  if (here.some((c) => c.state === 'asking')) return 'Waits for your answer'
  const now = here.find((c) => c.state === 'running') ?? here.find((c) => c.state === 'waiting')
  if (!now) { const last = result(all); return last ? `Thinks. ${last}` : 'Thinks' }
  if (now.tool === 'run_command') { const before = kindOfCommand(field(now, 'command')) === 'tests' ? lastCount(all, now) : ''; return `${ran(all, now)}${before}` }
  const say = Object.hasOwn(SAYS, now.tool) ? SAYS[now.tool]! : null
  return say ? say(here.filter((c) => c.tool === now.tool)) : now.summary && now.summary.length <= 60 ? now.summary : 'Works on it'
}
/** While tests run again, the last count still says how near it is. */
function lastCount(all: ToolCall[], now: ToolCall): string {
  const before = all.slice(0, all.indexOf(now)).findLast((c) => c.tool === 'run_command' && (c.state === 'done' || c.state === 'failed') && kindOfCommand(field(c, 'command')) === 'tests'), n = before && counted(before.output ?? '')
  return n ? `. ${n.passed} of ${n.all} passed last time` : ''
}

const CODE = /\.(?:[cm]?[jt]sx?|py|rb|php|go|rs|java|kts?|cs|c|cc|cpp|h|hpp|swift|sh|ps1|lua|vue|svelte)$/i
/** What shows a model whether its code works: a command that does more than look, and a page or program it opens or uses. */
const TRIES = new Set(['open', 'look', 'press', 'picture', 'give_work'])
/** Files with code that were changed after the last thing that ran. Nobody has seen yet whether they work. */
export function untried(calls: Pick<ToolCall, 'tool' | 'state' | 'risk' | 'input'>[]): string[] {
  const ran = calls.findLastIndex((c) => (c.state === 'done' || c.state === 'failed') && (TRIES.has(c.tool) || (c.tool === 'run_command' && c.risk !== 'read')))
  return [...new Set(calls.slice(ran + 1).flatMap((c) => { const p = (c.tool === 'edit_file' || c.tool === 'write_file') && c.state === 'done' ? field(c, 'path') : ''; return CODE.test(p) ? [p] : [] }))]
}
/** Whether a check of the app has passed for what was done from this call on, with nothing changed after it. */
export function provenSince(steps: Step[], from: number): boolean {
  let proven = false
  for (const c of callsOf(steps).slice(from)) {
    if (c.tool === 'run_command' && c.risk !== 'read' && (c.state === 'done' || c.state === 'failed')) { const command = field(c, 'command'); if (proves(command)) proven = c.state === 'done'; else if (c.state === 'done') proven &&= kindOfCommand(command) !== 'other' }
    else if ((c.tool === 'edit_file' || c.tool === 'write_file' || c.tool === 'give_work') && c.state === 'done') proven = false
  }
  return proven
}
