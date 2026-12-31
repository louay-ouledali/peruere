import type { AppEvent, CheckKind, FailedTest, TestsRun } from '@app/shared'
import { counted, kindOfCommand } from '../work/words.ts'
import { oneLine } from './history.ts'
import { ranIn } from './proven.ts'

/** Reads the failed tests out of what Vitest, Jest, Node, pytest, Go and Cargo print. What it doesn't know gives nothing, and nothing is started for it. */

type Runner = 'vitest' | 'jest' | 'node' | 'pytest' | 'go' | 'cargo' | 'tsc' | 'eslint' | 'dotnet' | 'java'
export interface Read { by: Runner; name: string; /** As it was printed. */ path?: string; line?: number; text: string; /** What the program itself calls it. Missing for a whole file. */ id?: string }
const MOST = 100, LINES = 10, SIGNS = 800, NAME = 300
/** Written by the app when it left out the middle. What stood there can't be guessed. */
const CUT = /^\[\d+ characters left out\]$/, SCRIPT = '\\.[cm]?[jt]sx?'

/** The first lines, without what all of them are set in by. */
function first(lines: string[]): string {
  const all = lines.slice()
  while (all.length && !all[0]!.trim()) all.shift()
  const some = all.slice(0, LINES)
  while (some.length && !some.at(-1)!.trim()) some.pop()
  const by = Math.min(...some.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length))
  return some.map((l) => l.slice(by).trimEnd()).join('\n').slice(0, SIGNS)
}
/** The lines from here on until one that ends it. */
const until = (lines: string[], from: number, end: RegExp): string[] => { const n = lines.findIndex((l, i) => i >= from && (end.test(l) || CUT.test(l.trim()))); return lines.slice(from, n < 0 ? undefined : n) }
/** The first line of this file that a trace names. */
function lineIn(lines: string[], path: string): number | undefined {
  for (const l of lines) { const at = l.replaceAll('\\', '/').indexOf(`${path.replaceAll('\\', '/')}:`), n = at < 0 ? null : /^\d+/.exec(l.slice(at + path.length + 1)); if (n) return Number(n[0]) }
  return undefined
}

const VITEST = new RegExp(`^\\s*FAIL\\s+(?:\\|[^|]+\\|\\s+|[\\w@/.-]+\\s+)??([^\\s|](?:(?! {2})[^|])*?${SCRIPT})(?: > (.+?)| \\[ .+ \\])\\s*$`)
function vitest(lines: string[]): Read[] {
  const out: Read[] = []
  for (let i = 0; i < lines.length; i++) {
    const here: RegExpExecArray[] = []
    // Several that failed in the same way stand above one message.
    for (let m: RegExpExecArray | null; (m = VITEST.exec(lines[i] ?? '')); i++) here.push(m)
    if (!here.length) continue
    const body = until(lines, i, /^\s*⎯{3,}|^\s*FAIL\s/), text = first(until(body, 0, /^\s*❯ /))
    for (const m of here) { const line = lineIn(body.filter((l) => /^\s*❯ /.test(l)), m[1]!); out.push({ by: 'vitest', name: m[2] ?? m[1]!, path: m[1]!, ...(line ? { line } : {}), text, ...(m[2] ? { id: m[2] } : {}) }) }
    i--
  }
  return out
}
const JEST = new RegExp(`^FAIL (?:\\S+ )??(\\S.*?${SCRIPT})(?: \\([\\d.]+ m?s\\))?$`)
function jest(lines: string[]): Read[] {
  const out: Read[] = []
  let path: string | null = null
  for (const [i, l] of lines.entries()) {
    const file = JEST.exec(l)?.[1]
    if (file) { path = file; continue }
    // What belongs to the next file has another one, and after a cut nobody knows which.
    if (/^PASS /.test(l) || CUT.test(l.trim())) path = null
    const name = path === null ? undefined : /^ {2}● (.+?)\s*$/.exec(l)?.[1]
    if (!path || !name || name === 'Console') continue
    const body = until(lines, i + 1, /^ {2}● |^(?:FAIL|PASS) |^Test Suites: /), text = first(until(body, 0, /^\s+at \S|^\s*>?\s*\d+ \| /)), line = lineIn(body.filter((b) => /^\s+at /.test(b)), path), whole = name === 'Test suite failed to run'
    out.push({ by: 'jest', name: whole ? path : name, path, ...(line ? { line } : {}), text, ...(whole ? {} : { id: name }) })
  }
  return out
}
const place = (at: string): { path: string; line?: number } => { const m = /^(?:file:\/\/\/?(?=[A-Za-z]:|\/))?(.+?)(?::(\d+))?(?::\d+)?$/.exec(at.trim())!; return { path: m[1]!.replace(/\\\\/g, '\\'), ...(m[2] ? { line: Number(m[2]) } : {}) } }
function node(lines: string[]): Read[] {
  const out: Read[] = [], from = lines.findIndex((l) => /^✖ failing tests:/.test(l))
  if (from >= 0) for (let i = from; i < lines.length; i++) {
    const at = /^test at (.+)$/.exec(lines[i]!)?.[1], name = at && /^✖ (.+?)(?: \([\d.]+ms\))?(?: #.*)?$/.exec(lines[i + 1] ?? '')?.[1]
    if (at && name) out.push({ by: 'node', name, ...place(at), text: first(until(until(lines, i + 2, /^test at /), 0, /^\s+at \S/)), id: name })
  }
  // The other way it prints, for programs.
  for (const [i, l] of lines.entries()) {
    const m = /^(\s*)not ok \d+ - (.+?)(?: # .*)?$/.exec(l)
    if (!m || lines[i + 1]?.trim() !== '---') continue
    const body = until(lines, i + 2, /^\s*\.\.\.$/), of = (k: string): string => new RegExp(`^\\s*${k}: '?(.+?)'?$`).exec(body.find((b) => b.trimStart().startsWith(`${k}: `)) ?? '')?.[1] ?? '', at = of('location')
    // A group fails because of what is in it, and that stands there by itself.
    if (!at || of('failureType') === 'subtestsFailed') continue
    const e = body.findIndex((b) => /^\s*error: /.test(b)), said = /^\s*error: \|-?$/.test(body[e] ?? '') ? until(body, e + 1, new RegExp(`^${m[1]} {0,2}\\S`)) : [of('error')]
    out.push({ by: 'node', name: m[2]!, ...place(at), text: first(said), id: m[2]! })
  }
  return out
}
function pytest(lines: string[]): Read[] {
  const parts: { name: string; body: string[] }[] = []
  if (!lines.some((l) => /^=+ .*\b(?:failed|errors?)\b.* in [\d.]+s\b.*=+$|^\d+ (?:failed|errors?)\b.* in [\d.]+s/.test(l))) return []
  for (const [i, l] of lines.entries()) { const name = /^_{3,} (?:ERROR (?:at \w+ of|collecting) )?(.+?) _{3,}$/.exec(l)?.[1]; if (name) parts.push({ name, body: until(lines, i + 1, /^_{3,} .+ _{3,}$|^=+ .+ =+$/) }) }
  const read = (body: string[]): { path: string; line: number }[] => body.flatMap((l) => { const m = /^(\S[^:]*\.py):(\d+): /.exec(`${l} `); return m ? [{ path: m[1]!, line: Number(m[2]) }] : [] })
  const said = (body: string[]): string => first(body.filter((l) => /^E(?:\s|$)/.test(l)).map((l) => l.slice(1)))
  const short = lines.flatMap((l): Read[] => {
    const m = /^(?:FAILED|ERROR) (\S[^:]*?\.\w+)(?:::([^[]*?(?:\[.*?\])?))?(?: - (.*))?$/.exec(l)
    if (!m) return []
    const [, path, id, why = ''] = m, name = id?.replaceAll('::', '.'), part = parts.find((p) => (name ? p.name === name : p.name === path) && (!name || read(p.body).some((s) => s.path === path))), line = part && read(part.body).findLast((s) => s.path === path)?.line
    return [{ by: 'pytest', name: name ?? path!, path: path!, ...(line ? { line } : {}), text: (part && said(part.body)) || why, ...(id ? { id } : {}) }]
  })
  return short.length ? short : parts.flatMap((p): Read[] => { const s = read(p.body)[0]; return s ? [{ by: 'pytest', name: p.name, ...s, text: said(p.body), id: p.name.replaceAll('.', '::') }] : [] })
}
function go(lines: string[]): Read[] {
  const out: Read[] = [], before = new Map<string, string[]>()
  let runs: string | null = null
  for (const [i, l] of lines.entries()) {
    const now = /^\s*=== (?:RUN|CONT|NAME)\s+(\S+)/.exec(l)?.[1], end = /^(\s*)--- (FAIL|PASS|SKIP): (\S+) \([\d.]+s\)$/.exec(l)
    if (now) { runs = now; continue }
    if (!end) { if (runs && /^\s/.test(l)) before.set(runs, [...(before.get(runs) ?? []), l]); continue }
    runs = null
    if (end[2] !== 'FAIL') continue
    const body = [...(before.get(end[3]!) ?? []), ...until(lines, i + 1, /^\s*(?:---|===) |^\S/)], at = body.map((b) => /^\s+([\w.-]+\.go):(\d+): ?(.*)$/.exec(b)), n = at.findIndex(Boolean), m = at[n]
    out.push({ by: 'go', name: end[3]!, ...(m ? { path: m[1]!, line: Number(m[2]) } : {}), text: m ? first([m[3]!, ...body.slice(n + 1)].filter((b) => b.trim()).map((b) => b.trim())) : first(body), id: end[3]! })
  }
  // A test around others says nothing by itself.
  return out.filter((t) => t.text || !out.some((o) => o.name.startsWith(`${t.name}/`)))
}
function cargo(lines: string[]): Read[] {
  const names = new Set(lines.flatMap((l) => /^test (.+?)(?: - should panic)? \.\.\. FAILED$/.exec(l)?.[1] ?? []))
  for (const [i, l] of lines.entries()) if (l === 'failures:') for (const n of until(lines, i + 1, /^\S/)) if (/^ {4}[\w:]+$/.test(n)) names.add(n.trim())
  return [...names].map((name): Read => {
    const i = lines.indexOf(`---- ${name} stdout ----`), body = i < 0 ? [] : until(lines, i + 1, /^---- .+ ----$|^failures:$/), n = body.findIndex((l) => /^thread '.*' (?:\(\d+\) )?panicked at /.test(l)), l = body[n] ?? '', old = /panicked at '(.*)', (.+?):(\d+):\d+$/.exec(l), at = old ? [old[2]!, old[3]!] : /panicked at (.+?):(\d+):\d+:$/.exec(l)?.slice(1)
    return { by: 'cargo', name, ...(at ? { path: at[0]!, line: Number(at[1]) } : {}), text: old ? old[1]!.slice(0, SIGNS) : first(until(body, n + 1, /^note: |^stack backtrace:/)), id: name }
  })
}

/** Compilers that name file and line in one line: tsc, the C# build, javac, Kotlin and Maven. */
function compiled(lines: string[]): Read[] {
  const forms: [Runner, RegExp][] = [
    ['tsc', /^(?:\s*\d+>)?([^\s(][^(]*)\((\d+),\d+\): error ((?:TS|CS|MSB)\d+: .*?)(?: \[[^\]]*\])?$/], ['tsc', /^([^\s:][^:]*(?::[\\/][^:]*)?):(\d+):\d+ - error (TS\d+: .*)$/],
    ['java', /^\[ERROR\] (.+?\.(?:java|kt)):\[(\d+),\d+\] (.*)$/], ['java', /^(\S.*?\.(?:java|kt)):(\d+): error: (.*)$/], ['java', /^e: (?:file:\/\/\/?)?(.+?\.kt):(\d+):\d+:? (.*)$/],
  ]
  return lines.flatMap((l): Read[] => {
    for (const [by, form] of forms) {
      const m = form.exec(l)
      if (m) return [{ by: by === 'tsc' && /^(CS|MSB)/.test(m[3]!) ? 'dotnet' : by, name: `${m[1]!.split(/[\\/]/).at(-1)!}:${m[2]} ${m[3]!.split(':')[0]!.slice(0, 80)}`, path: m[1]!.trim(), line: Number(m[2]), text: m[3]! }]
    }
    return []
  })
}
/** ESLint puts the file above its lines. */
function eslint(lines: string[]): Read[] {
  const out: Read[] = []
  let path = ''
  for (const l of lines) {
    const file = /^((?:[A-Za-z]:)?[^\s:][^:]*\.\w{1,5})$/.exec(l)?.[1]
    if (file) { path = file; continue }
    const m = /^\s+(\d+):\d+\s+error\s+(.*?)(?:\s{2,}(\S+))?$/.exec(l)
    if (m && path) out.push({ by: 'eslint', name: `${path.split(/[\\/]/).at(-1)!}:${m[1]} ${m[3] ?? ''}`.trim(), path, line: Number(m[1]), text: m[2]! })
  }
  return out
}
/** Tests of .NET, Gradle and Maven. */
function others(lines: string[]): Read[] {
  const out: Read[] = []
  for (const [i, l] of lines.entries()) {
    const net = /^\s{2}Failed (.+?) \[[^\]]*\]$/.exec(l)?.[1]
    if (net) {
      const body = until(lines, i + 1, /^\s{2}(?:Failed|Passed|Skipped) |^(?:Failed|Passed)!/), from = body.findIndex((b) => /^\s*Error Message:/.test(b)), at = body.map((b) => / in (.+?):line (\d+)/.exec(b)).find(Boolean)
      out.push({ by: 'dotnet', name: net, ...(at ? { path: at[1]!, line: Number(at[2]) } : {}), text: from < 0 ? '' : first(until(body, from + 1, /^\s*Stack Trace:/)) })
      continue
    }
    const gradle = /^(\S+) > (.+?) FAILED$/.exec(l)
    if (gradle) {
      const body = until(lines, i + 1, /^\S/), at = body.map((b) => /\bat (?:\S+\()?([\w$]+\.(?:java|kt)):(\d+)/.exec(b)).find(Boolean)
      out.push({ by: 'java', name: `${gradle[1]}.${gradle[2]}`, ...(at ? { path: at[1]!, line: Number(at[2]) } : {}), text: first(until(body, 0, /^\s+at \S/)) })
      continue
    }
    const maven = /^\[ERROR\]\s+([\w$]+(?:\.[\w$]+)*)\.([\w$]+):(\d+) (.*)$/.exec(l)
    if (maven) out.push({ by: 'java', name: `${maven[1]}.${maven[2]}`, path: `${maven[1]!.split('.').at(-1)!}.java`, line: Number(maven[3]), text: maven[4]! })
  }
  return out
}

const SHORT = '[This is the short form of ', MOST_TOLD = 12, TOLD_SIGNS = 400
/** The short form itself is read back, because it is what stands in the chat. */
function short(lines: string[]): Read[] {
  const out: Read[] = [], by = /\((\w+)\)$/.exec(lines[0] ?? '')?.[1] as Runner
  for (const [i, l] of lines.entries()) {
    const name = /^\d+\) (.*)$/.exec(l)?.[1]
    if (!name) continue
    const body = until(lines, i + 1, /^\d+\) |^\[|^(?:Tests|Errors): /), at = /^ {3}at (.+?)(?::(\d+))?$/.exec(body[0] ?? '')
    out.push({ by, name, ...(at ? { path: at[1]!, ...(at[2] ? { line: Number(at[2]) } : {}) } : {}), text: body.slice(at ? 1 : 0).map((b) => b.slice(3)).join('\n').trimEnd(), ...(by === 'tsc' || by === 'eslint' ? {} : { id: name }) })
  }
  return out
}

/** What a test run or a build printed, in few words for the model. null: it is short, or not understood, and goes as it is. */
export function briefly(command: string, output: string): string | null {
  const kind = kindOfCommand(command)
  if (kind === 'other' || kind === 'install' || output.length < 2_500) return null
  const plain = output.replace(/\x1b\[[\d;]*m/g, ''), all = failedIn(plain), n = counted(plain) ?? counted(plain.split(/^✖ failing tests:/m)[0]!), many = plain.split('\n').length
  const whole = `${SHORT}${many} lines. For all of them call run_command again with the same command and "whole": true. Nothing is run for that.]`
  if (!all.length) return n && n.passed === n.all ? `Tests: ${n.passed} passed\n${whole}` : null
  const told = all.slice(0, MOST_TOLD).map((t, i) => `${i + 1}) ${oneLine(t.name, NAME)}${t.path ? `\n   at ${t.path}${t.line ? `:${t.line}` : ''}` : ''}\n${t.text.slice(0, TOLD_SIGNS).split('\n').map((l) => `   ${l}`).join('\n')}`)
  const head = kind === 'tests' && n ? `Tests: ${Math.max(all.length, n.all - n.passed)} failed, ${n.passed} passed (${all[0]!.by})` : `Errors: ${all.length} (${all[0]!.by})`
  return [head, ...told, ...(all.length > told.length ? [`[${all.length - told.length} more failures are not listed.]`] : []), ...(told.join('').length > 2_000 ? [head] : []), whole].join('\n')
}

export function failedIn(output: string): Read[] {
  const lines = output.split(/\r?\n/), seen = new Set<string>()
  return (output.includes(SHORT) ? [short] : [vitest, jest, node, pytest, go, cargo, compiled, eslint, others]).flatMap((read) => read(lines)).filter((t) => { const key = `${t.path ?? ''}\n${t.name}`; return !seen.has(key) && seen.add(key) }).slice(0, MOST)
}

/** A name as a pattern. Every sign that means something to a pattern or to a shell becomes a dot, which fits any sign, so nothing out of a name can become a command. */
const pattern = (name: string): string => { const n = name.replace(/ [>›] /g, '\n').replace(/[^\w ,:\n]/g, '.').replaceAll('\n', ' .*'); return n.length > 200 ? n.slice(0, 200) : `${n}$` }
const SAFE = /^(?!-)[\w./@+()[\]:, -]+$/
/** The command for one test, in the way the tests ran. null when something in it could mean more than a name. */
export function oneOf(t: Read, command: string): string | null {
  if (t.by === 'tsc' || t.by === 'eslint' || t.by === 'dotnet' || t.by === 'java') return null
  const path = t.path?.replaceAll('\\', '/'), npx = /\bpnpm\b/.test(command) ? 'pnpm exec' : /\byarn\b/.test(command) ? 'yarn' : /\bbunx?\b/.test(command) ? 'bunx' : 'npx'
  if (t.by === 'cargo') return /^[\w:]+$/.test(t.id ?? '') ? `cargo test ${t.id} -- --exact` : null
  if (t.by === 'go') return t.id ? `go test ${path?.includes('/') && SAFE.test(path) ? `"./${path.slice(0, path.lastIndexOf('/'))}"` : './...'} -run '${t.id.split('/').map((p) => `^${p.replace(/[^\w-]/gu, '.')}$`).join('/')}'` : null
  if (!path || !SAFE.test(path)) return null
  if (t.by === 'pytest') { const how = /(?:\b(?:uv|poetry) run )?(?:\bpython[\d.]*(?:\.exe)? -m )?\bpytest\b/.exec(command)?.[0] ?? 'python -m pytest', id = t.id && !SAFE.test(t.id) ? t.id.replace(/\[.*$/s, '') : t.id; return id === undefined ? `${how} "${path}"` : SAFE.test(id) ? `${how} "${path}::${id}"` : null }
  if (t.by === 'node') { const more = (/\bnode\b/.test(command) ? command.match(/--(?:(?:import|loader|require)[= ][\w./@:-]+|experimental-[\w-]+)/g) ?? [] : []).map((o) => `${o} `).join(''); return `node ${more}--test --test-name-pattern="${pattern(t.id ?? '')}" "${path}"` }
  return t.by === 'jest' ? `${npx} jest "${path.replace(/[()[\]+]/g, '.')}"${t.id ? ` -t "${pattern(t.id)}"` : ''}` : `${npx} vitest run "${path}"${t.id ? ` -t "${pattern(t.id)}"` : ''}`
}

/** The failed ones of the last tests in a chat. `where` finds the files in the project, and what isn't there gets no place. */
export async function testsOf(events: readonly AppEvent[], where: (names: string[]) => Promise<(string | null)[]>): Promise<TestsRun> {
  // The last run of each kind of check. One of a kind says nothing about the others.
  const runs: { kind: CheckKind; command: string; output: string; old: boolean }[] = []
  ranIn(events, { change: () => { for (const r of runs) r.old = true }, ran: (command, output) => {
    const kind = kindOfCommand(command)
    if (kind === 'other' || kind === 'install') return
    const at = runs.findIndex((r) => r.kind === kind)
    if (at >= 0) runs.splice(at, 1)
    runs.unshift({ kind, command, output, old: false })
  } })
  // The newest that failed somewhere, else the last tests.
  const run = runs.find((r) => failedIn(r.output).length) ?? runs.find((r) => r.kind === 'tests')
  if (!run) return { command: null, failed: [], old: false, more: false }
  const all = failedIn(run.output), names = [...new Set(all.flatMap((t) => t.path ?? []))], found = new Map((await where(names)).map((p, i) => [names[i]!, p])), n = run.kind === 'tests' ? counted(run.output) : null
  if (!all.length && !n) return { command: null, failed: [], old: false, more: false }
  const failed = all.map((t): FailedTest => {
    const path = t.path ? found.get(t.path) : null
    // Go names only the file, and its folder is needed for the command.
    const one = oneOf(t.by === 'go' && path ? { ...t, path } : t, run.command)
    return { name: oneLine(t.name, NAME), ...(path ? { path, ...(t.line ? { line: t.line } : {}) } : {}), text: t.text, ...(one ? { one } : {}) }
  })
  return { kind: run.kind, command: run.command, failed, old: run.old, more: !!n && n.all - n.passed > failed.length }
}
