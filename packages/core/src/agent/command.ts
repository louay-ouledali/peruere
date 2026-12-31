import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import type { Risk } from '@app/shared'
import { inCommand, inOddLine } from '../accounts/find.ts'
import type { AccountStep } from '../accounts/steps.ts'
import { split, type Part, type ShellKind } from './lines.ts'
import { CMDLETS, DATE, GIT_COMMIT, GIT_CONFIG, GIT_SHOWS, GIT_SWITCH, GIT_WRITES, NPM_LIST, parse, parseCmdlet, parseFind, RG, RM, SHOWS, UNIQ, WRITES, type Given, type Parsed } from './options.ts'
import { isSecret, startsPrograms, type Place, type Spot } from './place.ts'

export interface Verdict {
  risk: Risk
  /** It runs code of the project: tests, builds, scripts. Free only at the freest level. */
  runs: boolean
  why: string | null
  /** What "always" would allow from now on. null when this must be asked every time. */
  keys: string[] | null
  /** It is only about looking at something new, so even a session that may only read can ask for it. */
  looks?: boolean
  /** What it would do in accounts of the user. The script in accounts/guard.ts decides about these, and `rest` is what everything else in the command would mean. */
  account?: AccountStep[]
  rest?: Verdict
  /** It would show a key, so it is never done, whatever the user allows. */
  never?: string
}

const READ: Verdict = { risk: 'read', runs: false, why: null, keys: [] }
const CHANGE: Verdict = { risk: 'change', runs: false, why: null, keys: [] }
const runs = (key: string | null, why = 'It runs code of this project.'): Verdict => ({ risk: 'risky', runs: true, why, keys: key ? [key] : null })
const ask = (why: string, key: string | null = null): Verdict => ({ risk: 'risky', runs: false, why, keys: key ? [key] : null })
const heavy = (v: Verdict): number => (v.risk === 'read' ? 0 : v.risk === 'change' ? 1 : v.runs ? 2 : 3)
const worse = (a: Verdict, b: Verdict | null): Verdict => (b && heavy(b) > heavy(a) ? b : a)

const UNKNOWN = 'It uses an option the app doesn\'t know.'
const OUT = 'It reaches outside the folder of this chat.'
const SECRETS = 'It also opens files that may hold passwords or keys.'
const FAKE_GIT = 'It may use a git folder that was made inside the project, and the settings in there can start programs.'
const SENDS = 'It may send your project somewhere.'
const NET = 'It downloads from the internet and may run what it downloads.'

/** Where a command runs. */
interface Here { place: Place; /** The folder in which the whole line starts. */ from: string; at: string; kind: ShellKind; /** PowerShell can hand it files, not text, from the command before: files of this folder, or any. */ files: 'no' | 'here' | 'any'; piped: boolean; /** A command before it in the line changes files, so the folder may look different when this one runs. */ changed: boolean }

/**
 * Says how risky a command is. This is a reader, not a wall: a program that was allowed to run can do whatever it wants.
 * It never looks for what is bad. It knows what is harmless, down to the single option, and everything else has to be asked.
 * `from`: the folder in which the shell will start.
 */
export function judge(command: string, kind: ShellKind, place: Place, from = place.root): Verdict {
  /** Each step remembers where it happens, so that what it would send is looked for there. */
  const there = (steps: AccountStep[], at: string): AccountStep[] => (at === place.root ? steps : steps.map((s) => ({ ...s, in: at })))
  const parts = split(command, kind)
  if (typeof parts === 'string') {
    const f = inOddLine(command, from), v = ask(parts)
    return f.never ? { ...ask(f.never), never: f.never } : f.steps.length ? { ...v, account: there(f.steps, from), rest: v } : v
  }
  if (!parts.length) return ask('The command is empty.')
  let at = from
  let worst = READ
  let keys: string[] | null = []
  let files: Here['files'] = 'no'
  /** Only commands that changed the folder so far. Later in a line nobody can tell whether such a change took place. */
  let start = true
  let changed = false
  /** A `cd` after `&&` only counts for what follows with `&&`. */
  let loose = false
  const account: AccountStep[] = []
  for (const [i, p] of parts.entries()) {
    const piped = p.after === '|'
    let v: Verdict
    if (p.words.length && isMove(p.words[0]!, kind)) {
      const certain = start || (!changed && (p.after === ';' ? !loose : p.after === '&&'))
      if (!start && p.after === '&&') loose = true
      const to = certain && !p.writes.length && parts[i + 1]?.after !== '|' && parts[i + 1]?.after !== '||' ? moveTo(p, { place, from, at, kind, files: 'no', piped, changed }) : ask('It moves to a place the app can\'t follow.')
      if (typeof to === 'string') { at = to; v = READ } else v = to
    } else {
      start = false
      const here: Here = { place, from, at, kind, files: piped ? files : 'no', piped, changed }
      const f = p.words.length ? inCommand(p.words, at, kind, place) : null
      if (f?.never) return { ...ask(f.never), never: f.never }
      v = loose && p.after !== '&&' && p.after !== '|' ? ask('The app can\'t tell in which folder this runs.') : p.lists && !Object.hasOwn(CMDLETS, p.words[0]?.toLowerCase() ?? '') && !/^(echo|write|write-output)$/i.test(p.words[0] ?? '') ? f?.reads ? looking(p, here) : ask('It uses signs that the app can\'t read safely.') : f?.reads ? looking(p, here) : one(p, here)
      if (f?.steps.length) { account.push(...there(f.steps, at)); v = besides(f.held, v, p, here); keys = null }
      const name = p.words[0]?.toLowerCase() ?? ''
      const does = kind === 'powershell' && Object.hasOwn(CMDLETS, name) ? CMDLETS[name]!.does : null
      files = /^(gcm|get-command)$/.test(name) ? 'any' : does === 'names' ? 'here' : does === 'filters' ? here.files : 'no'
    }
    for (const target of p.writes) {
      const w = touch(target, { place, from, at, kind, files: 'no', piped, changed }) ?? CHANGE
      if (heavy(w) > heavy(v)) v = w
      else if (w.keys === null) v = { ...v, keys: null }
    }
    if (v.risk !== 'read') changed = true
    if (heavy(v) > heavy(worst)) worst = v
    if (v.keys === null) keys = null
    // The same words in another folder are another command.
    else keys?.push(...(at === place.root ? v.keys : v.keys.map((k) => `${k} (in ${path.relative(place.root, at).replaceAll('\\', '/')})`)))
  }
  // A script that is written and started in the same line isn't there yet, so its words are looked for in the line itself.
  if (!account.length && worst.risk === 'risky' && />|<<|\btee\b|\b(set|add)-content\b|\bout-file\b/i.test(command)) account.push(...there(inOddLine(command, from).steps, from))
  const all = { ...worst, keys: keys && [...new Set(keys)] }
  return account.length ? { ...ask(account.map((s) => s.what).join(' ')), account, rest: worst.risk === 'risky' ? { ...worst, keys: null } : worst } : all
}

/** A command that only looks at a service, such as `gh repo list`. */
function looking(p: Part, h: Here): Verdict {
  // The shell would put names of files here, and one can be called like an option.
  if (p.wild.some(Boolean) || /[\\/]/.test(p.words[0]!)) return ask('The app can\'t tell what this would do.')
  return impostor(p.words[0]!, h) ?? planted(h) ?? READ
}
/** What is left to ask about a command besides the step in the account itself. */
function besides(held: boolean, v: Verdict, p: Part, h: Here): Verdict {
  // Something else starts it, so that counts too. A name such as "deploy" says no more than what was found.
  if (held) return v.why === SENDS ? runs(null) : v
  const name = p.words[0]!, odd = /[\\/]/.test(name) ? ask('The app can\'t tell which program this is.') : impostor(name, h) ?? planted(h)
  if (odd) return odd
  if (v.why === FAKE_GIT) return v
  if (p.wild.some(Boolean)) return ask('The app can\'t tell which files it works on.')
  // Files that go along. Titles and texts are no paths.
  return arguments_(READ, p.words.slice(1).filter((w) => !/\s/.test(w) && !/^[a-z+]+:\/\//i.test(w) && !/^[+:]/.test(w)), [], -1, h)
}
/** A file of the project that has the name of a program could be started in its place. */
function impostor(name: string, h: Here): Verdict | null {
  const bare = name.replace(/\.(exe|cmd|bat|com|ps1)$/i, '')
  return process.platform === 'win32' && [h.at, h.from, h.place.root].some((d) => ['exe', 'cmd', 'bat', 'com', 'ps1'].some((e) => existsSync(path.join(d, `${bare}.${e}`)))) ? ask(`There is a file called ${bare} in this folder that could start in place of the real program.`) : null
}

const isMove = (word: string, kind: ShellKind): boolean => (kind === 'bash' ? /^(cd|pushd)$/ : /^(cd|chdir|sl|set-location|pushd|push-location)$/i).test(word)
/** The folder that `cd` goes to, if that is certain. */
function moveTo(p: Part, h: Here): string | Verdict {
  const odd = ask('It moves to a place the app can\'t follow.')
  const to = p.words.slice(1).filter((w) => !(h.kind === 'powershell' && /^-(path|literalpath)$/i.test(w)))
  if (to.length !== 1 || to[0]!.startsWith('-') || p.wild.some(Boolean) || /[*?[]/.test(to[0]!)) return odd
  const spot = look(to[0]!, h)
  if (typeof spot === 'string' || !spot.inside) return ask('It works outside the folder of this chat.')
  // Behind a link, `..` means one thing to the shell and another to the programs it starts.
  if (!same(spot.full, path.resolve(h.at, plainName(to[0]!, h) ?? ''))) return odd
  try { return statSync(spot.full).isDirectory() ? spot.full : odd } catch { return ask('It moves to a folder that isn\'t there.') }
}

const same = (a: string, b: string): boolean => (process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase())
/** The name as the system reads it. null when it can only lead outside. */
function plainName(word: string, h: Here): string | null {
  let name = word
  if (/^~/.test(name)) return null
  if (process.platform === 'win32') {
    if (h.kind === 'bash') {
      const drive = /^\/([a-z])(\/.*)?$/i.exec(name)
      if (drive) name = `${drive[1]}:${drive[2] ?? '/'}`
      else if (name.startsWith('/') && !name.startsWith('//')) return null
    }
    // Windows drops dots and spaces at the end of a name, so `.git.` is `.git`.
    const parts = name.split(/([\\/])/).map((s) => (s === '.' || s === '..' ? s : s.replace(/[. ]+$/, '')))
    if (parts.some((s, i) => !s && i % 2 === 0 && name.split(/([\\/])/)[i])) return null
    name = parts.join('')
  }
  // PowerShell goes through both kinds of slash on every system.
  else if (h.kind === 'powershell') name = name.replaceAll('\\', '/')
  // PowerShell reads more than files this way: Env:NAME, HKLM:\..., Function:...
  return h.kind === 'powershell' && /^\w{2,}:/.test(name) ? null : name
}
function look(word: string, h: Here): Spot | 'outside' {
  const name = plainName(word, h)
  if (name === null) return 'outside'
  try {
    // In a/link/../b, some programs go back from the link and others from where it leads.
    for (const m of name.matchAll(/[^\\/.][^\\/]*[\\/]+(?=\.\.([\\/]|$))/g)) {
      const before = name.slice(0, m.index + m[0].length)
      if (!same(h.place.look(before, h.at).full, path.resolve(h.at, before))) return 'outside'
    }
    return h.place.look(name, h.at)
  } catch { return 'outside' }
}

/** What stands against touching this place. null when it lies inside the folder and holds no secret. */
function touch(name: string, h: Here): Verdict | null {
  if (!name || (h.kind === 'bash' && name === '/dev/null')) return null
  const s = look(name, h)
  if (s === 'outside' || !s.inside) return ask(OUT)
  if (s.app) return ask('It touches the data of the app itself.')
  if (s.secret) return ask('It opens a file that may hold passwords or keys.')
  if (s.git) return ask('It touches the inside of git.')
  return null
}

/** The names a pattern stands for, as they are on the disk now. null when that can't be told. */
function expand(pattern: string, h: Here): string[] | null {
  const parts = pattern.split(/[\\/]/)
  let found = ['']
  let open = false
  for (const [i, part] of parts.entries()) {
    const join = (base: string, name: string): string => (i === 0 ? name : `${base}/${name}`)
    if (!/[*?[]/.test(part)) {
      if (open && part === '..') return null
      found = found.map((b) => join(b, part))
      continue
    }
    open = true
    // Sets such as []a] and [[:alpha:]] have rules of their own.
    if ((part.match(/\*/g)?.length ?? 0) > 8 || /\[[!^]?\]|\[[^\]]*(\[|$)/.test(part)) return null
    // A set such as [abc] is taken as any letter, which only finds more.
    const fits = new RegExp(`^${part.replace(/\[[^\]]*\]/g, '\u0001').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replaceAll('?', '.').replaceAll('\u0001', '.')}$`, 'is')
    const next: string[] = []
    for (const base of found) {
      const s = look(base || (i === 0 ? '.' : '/'), h)
      if (s === 'outside' || !s.inside) return null
      let names: string[]
      try { names = readdirSync(s.full) } catch { continue }
      for (const n of names) if (fits.test(n) && (h.kind === 'powershell' || part.startsWith('.') || !n.startsWith('.'))) next.push(join(base, n))
      if (next.length > 5_000) return null
    }
    found = next
  }
  return found
}

/** Looks at one word, with the patterns in it worked out. */
function word(g: Given, h: Here): Verdict | null {
  if (!g.wild) return g.kind === 'path' ? touch(g.text, h) : null
  const names = expand(g.text, h)
  if (!names) return ask('Its pattern may reach outside the folder of this chat.')
  // The shell puts the names in place of the pattern, and a file can be called like an option.
  if (h.kind === 'bash' && names.some((n) => n.startsWith('-'))) return ask('A file here is named like an option, and the program would take it for one.')
  let v: Verdict | null = null
  for (const n of names) if ((v = touch(n, h))) return v
  // Without a match, the pattern itself is the name.
  return names.length ? null : touch(g.text.replace(/[*?[].*$/, '') || '.', h)
}
/** The verdict for a command whose words are all known: `v`, unless one of them leads somewhere else. */
function settle(p: Parsed | null, h: Here, v: Verdict): Verdict {
  if (!p) return ask(UNKNOWN)
  for (const g of p.words) { const r = word(g, h); if (r) return r }
  return v
}

/** A command that opens every file below these places. */
function everything(places: string[], h: Here, o: { links?: boolean; hidden?: boolean; only?: string[]; not?: string[] } = {}): Verdict | null {
  // Only plain patterns can narrow it down. {a,b} and [ab] mean different things to different programs.
  const simple = o.only?.every((g) => /^[\w.*?-]+$/.test(g)) ? o.only : undefined
  for (const name of places.length ? places : ['.']) {
    // For a pattern, the folder it starts in.
    const s = look(name.replace(/[^\\/]*[*?[].*$/, '') || '.', h)
    if (s === 'outside') return ask(OUT)
    const scan = h.place.scan(s.full)
    if (!scan.whole) return ask('There are too many files here to look for passwords and keys first.')
    if (o.links && scan.links) return ask('It follows links, and those can lead out of the folder of this chat.')
    const pattern = (g: string): RegExp => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replaceAll('?', '.')}$`, 'is')
    const only = simple?.map(pattern)
    // Left out: only what is written plainly, and in the same letters.
    const not = (o.not ?? []).filter((g) => /^[\w.*-]+$/.test(g)).map((g) => new RegExp(pattern(g).source, 's'))
    // What counts as hidden starts below the folder that was named.
    const top = path.relative(h.place.root, s.full).replaceAll('\\', '/')
    const below = (f: string): string => (top && f.startsWith(`${top}/`) ? f.slice(top.length + 1) : f === top ? '' : f)
    if (scan.secrets.some((f) => !not.some((r) => r.test(f.split('/').at(-1)!)) && (o.hidden !== false || !/(^|\/)\./.test(below(f))) && (!only || only.some((r) => r.test(f.split('/').at(-1)!))))) return ask(SECRETS)
  }
  return null
}
/** What gets a new name must not hold anything that is only known by its old one, or that leads elsewhere from its new place. */
function moved(sources: string[], h: Here): Verdict | null {
  for (const name of sources.flatMap((f) => (/[*?[]/.test(f) ? expand(f, h) ?? [f] : [f]))) {
    const s = look(name, h)
    if (s === 'outside') return ask(OUT)
    if (!same(s.full, path.resolve(h.at, plainName(name, h)!))) return ask('It moves or copies a link, and from its new place that can lead somewhere else.')
    if (!existsSync(s.full)) { if (h.changed) return ask('It moves or copies something that isn\'t there yet, so the app can\'t look at it first.'); continue }
    if (!statSync(s.full).isDirectory()) continue
    const scan = h.place.scan(s.full)
    if (!scan.whole) return ask('There are too many files here to look for passwords and keys first.')
    if (scan.secrets.length) return ask('It moves or copies files that may hold passwords or keys.')
    if (scan.git) return ask('It touches the inside of git.')
    if (scan.links || scan.packages) return ask('It moves or copies links, and from their new place those can lead somewhere else.')
  }
  return null
}
const given = (p: Parsed, kind: 'path' | 'text'): string[] => p.words.filter((w) => w.kind === kind).map((w) => w.text)

/** Tools that check a project. Their arguments only choose what they check, so "always" covers those too. */
const CHECKS = new Set(['tsc', 'eslint', 'prettier', 'biome', 'vitest', 'jest', 'mocha', 'pytest', 'ruff', 'mypy', 'black', 'flake8', 'pylint', 'isort', 'gofmt', 'rustfmt', 'tox', 'rspec', 'phpunit'])
/** Tools that build it or run something of it. Here "always" means exactly the same words. */
const BUILDS = new Set(['vite', 'webpack', 'rollup', 'esbuild', 'make', 'nmake', 'ninja', 'cmake', 'ctest', 'msbuild', 'gcc', 'g++', 'clang', 'clang++', 'cl', 'rustc', 'javac', 'java', 'kotlinc', 'gradle', 'gradlew', 'mvn', 'mvnw', 'ruby', 'rake', 'php', 'swift', 'zig', 'lua', 'perl', 'rscript', 'latexmk', 'pdflatex'])
/** Options of such tools that only choose what is checked and how it is shown. With any other option, "always" means exactly the same words. */
const HARMLESS = new Set('q v vv x s k t w m l i p b u h run watch reporter coverage no-coverage check write fix noEmit project build incremental cache quiet verbose ext max-warnings bail silent color no-color tb testNamePattern grep maxfail lf ff pretty strict help passWithNoTests runInBand race count short cover timeout bench failfast release workspace all all-targets all-features lib bins tests doc nocapture test-threads test test-only test-name-pattern test-reporter=spec test-reporter=dot test-reporter=tap test-concurrency experimental-test-coverage no-build no-restore c configuration'.split(' '))
const plainly = (words: string[], short: number): string => (words.every((w) => !w.startsWith('-') || /^-+\d*$/.test(w) || HARMLESS.has(w.replace(/^-+/, '')) || HARMLESS.has(w.replace(/^-+/, '').split('=')[0]!)) ? words.slice(0, short).join(' ') : exact(words))
const exact = (words: string[]): string => words.map((w) => (/^$|[\s"']/.test(w) ? JSON.stringify(w) : w)).join(' ')

function one(p: Part, h: Here): Verdict {
  if (!p.words.length) return CHANGE
  const [first, ...args] = p.words as [string, ...string[]]
  const wild = p.wild.slice(1)
  if (/^\w+\+?=/.test(first)) return ask('It changes the surroundings of the command.')
  if (first === '[' && h.kind === 'bash') return args.at(-1) === ']' ? shown('test', args.slice(0, -1), wild.slice(0, -1), h)! : ask(UNKNOWN)
  if (p.wild[0] || /[*?[]/.test(first)) return ask('The app can\'t tell which program this is.')
  const shell = h.kind === 'powershell'
  // Only a bare name is a command of the shell. With a folder or an ending it is a program, and `sc.exe` is not `sc`.
  if (!/[\\/.]/.test(first)) {
    const v = shell ? cmdlet(first.toLowerCase(), args, h) : shown(first, args, wild, h)
    if (v) return v
  }
  return program(first, args, wild, h)
}

/** Programs of Bash that show or change files. null when it isn't one of them. */
function shown(name: string, args: string[], wild: boolean[], h: Here): Verdict | null {
  const text = (): Verdict => settle({ words: args.map((a, i) => ({ text: a, kind: 'text' as const, wild: wild[i]! })), options: new Set() }, h, READ)
  // `printf -v` sets a variable, and those can decide which program starts next.
  if (name === 'echo' || name === 'printf') return name === 'printf' && args[0]?.startsWith('-') ? ask(UNKNOWN) : text()
  if (name === 'command') return args[0] === '-v' && args.length > 1 ? text() : ask('The app doesn\'t know this program.')
  if (name === 'find') return settle(parseFind(args, wild), h, READ)
  if (name === 'sed') return args[0] === '-n' && /^(\d+|\$|\/[^/\n]*\/)(,(\d+|\$|\/[^/\n]*\/))?p$/.test(args[1] ?? '') ? settle(parse(args.slice(2), wild.slice(2), { words: ['path'] }), h, READ) : ask('It can change files or start programs this way.')
  if (name === 'uniq') { const p = parse(args, wild, UNIQ); return settle(p, h, (p && given(p, 'path').length > 1) || wild.some(Boolean) ? CHANGE : READ) }
  if (name === 'date') { const p = parse(args, wild, DATE); const own = p && (p.options.has('d') || p.options.has('date')) ? 1 : 0; return p?.words.slice(own).every((w) => w.text.startsWith('+')) ? settle(p, h, READ) : ask('It can change the clock of the computer.') }
  if (Object.hasOwn(SHOWS, name)) {
    const p = parse(args, wild, SHOWS[name]!)
    const v = settle(p, h, READ)
    if (v !== READ || !p) return v
    if (name === 'jq' && /env|input|import|include/i.test(given(p, 'text')[0] ?? '')) return ask('It can show more than the file it is given.')
    if (/^[ef]?grep$/.test(name)) return grep(args, wild, p, h) ?? READ
    if (name === 'rg') return rg(args, wild, p, h) ?? READ
    if (name === 'diff' && given(p, 'path').some((f) => isFolder(f, h))) return everything(given(p, 'path'), h, { links: true }) ?? READ
    return v
  }
  if (Object.hasOwn(WRITES, name)) {
    const p = parse(args, wild, WRITES[name]!)
    const v = settle(p, h, CHANGE)
    return v === CHANGE && /^(cp|mv)$/.test(name) ? moved(given(p!, 'path').slice(0, -1), h) ?? CHANGE : v
  }
  if (name === 'rm' || name === 'unlink' || name === 'rmdir') {
    if (!args.length || wild.some(Boolean)) return ask('It deletes several files at once.')
    const p = parse(args, wild, RM)
    return p ? settle(p, h, runs(null, 'It deletes files.')) : ask('It deletes several files at once.')
  }
  return null
}
function isFolder(name: string, h: Here): boolean {
  if (/[*?[]/.test(name)) return true
  const s = look(name, h)
  try { return s !== 'outside' && statSync(s.full).isDirectory() } catch { return false }
}
/** The value of an option each time it is given, for `--include=*.ts` and the like. */
function values(args: string[], names: RegExp): string[] {
  return args.flatMap((a, i) => { const cut = a.indexOf('='); return names.test(cut < 0 ? a : a.slice(0, cut)) ? [cut < 0 ? args[i + 1] ?? '*' : a.slice(cut + 1)] : [] })
}
/** The places a search looks in: the words after the pattern, unless the pattern came as an option. */
function searched(p: Parsed): string[] {
  const own = ['f', 'file'].filter((o) => p.options.has(o)).length
  return given(p, 'path').slice(own)
}
function grep(args: string[], wild: boolean[], p: Parsed, h: Here): Verdict | null {
  const pattern = withPattern(args, wild, SHOWS.grep!, p, h)
  if (pattern) return pattern
  const links = p.options.has('R') || p.options.has('dereference-recursive')
  if (!links && !p.options.has('r') && !p.options.has('recursive')) return null
  const only = values(args, /^--include$/)
  return everything(searched(p), h, { links, only: only.length ? only : undefined, not: values(args, /^--exclude$/) })
}
function rg(args: string[], wild: boolean[], p: Parsed, h: Here): Verdict | null {
  const pattern = withPattern(args, wild, RG, p, h)
  if (pattern) return pattern
  if (p.options.has('files') || p.options.has('type-list')) return null
  const only = values(args, /^(-g|--glob|--iglob)$/).filter((g) => !g.startsWith('!'))
  // A pattern given this way finds hidden files too.
  return everything(searched(p), h, { hidden: p.options.has('hidden') || only.length > 0, only: only.length ? only : undefined })
}
/** When the pattern comes as an option, or isn't needed, the first word is a file too. */
function withPattern(args: string[], wild: boolean[], o: Parameters<typeof parse>[2], p: Parsed, h: Here): Verdict | null {
  if (!['e', 'f', 'regexp', 'file', 'files', 'type-list'].some((x) => p.options.has(x))) return null
  const q = parse(args, wild, { ...o, words: ['path'] })
  if (!q) return ask(UNKNOWN)
  p.words = q.words
  const v = settle(q, h, READ)
  return v === READ ? null : v
}

/** Commands of PowerShell. null when it isn't one of them. */
function cmdlet(name: string, args: string[], h: Here): Verdict | null {
  if (/^(write-output|echo|write|write-host)$/.test(name)) return args.some((a) => /^-/.test(a)) ? ask(UNKNOWN) : READ
  if (!Object.hasOwn(CMDLETS, name)) return null
  const c = CMDLETS[name]!
  const p = parseCmdlet(args, c)
  if (!p) return ask(UNKNOWN)
  const recurse = ['recurse', 'r', 'rec', 's', 'depth'].some((o) => p.options.has(o))
  // What comes through the pipe can be the names of files to work on.
  if (h.piped && !['filters', 'reads', 'writes'].includes(c.does)) return ask('It gets the names of its files from the command before, so the app can\'t see them.')
  if (c.does === 'deletes') return !p.words.length || p.words.some((w) => w.wild) ? ask('It deletes several files at once.') : settle(p, h, runs(null, 'It deletes files.'))
  const bare = !given(p, 'path').length
  if (c.does === 'reads' && h.files === 'here') return settle(p, h, everything([], { ...h, at: h.place.root }, { links: true }) ?? READ)
  // Text in a pipe is searched as text, but only when it is text.
  if (bare && ((c.does === 'reads' && (!h.piped || h.files === 'any' || !/^(sls|select-string)$/.test(name))) || (c.does === 'writes' && h.piped))) return ask('The app can\'t tell which files it works on.')
  if (c.does === 'names' && recurse) return settle(p, h, everything(given(p, 'path'), h, { links: true, only: [] }) ?? READ)
  if (/^(ni|new-item)$/.test(name) && values(args.map((a) => a.replace(/^(-\w+):/, '$1=')), /^-(itemtype|type)$/i).some((t) => !/^(file|directory)$/i.test(t))) return ask('It makes a link to another place.')
  if (/^(ren|rni|rename-item)$/.test(name) && given(p, 'path').some((f, i) => i > 0 && /[\\/:]/.test(f))) return ask(UNKNOWN)
  if (c.does === 'moves' && !/^(mkdir|md|new-item|ni)$/.test(name)) { const v = settle(p, h, CHANGE); return v === CHANGE ? moved(given(p, 'path'), h) ?? CHANGE : v }
  return settle(p, h, c.does === 'moves' || c.does === 'writes' ? CHANGE : READ)
}

/** Everything that is a program of its own: git, npm, compilers, scripts. */
function program(first: string, args: string[], wild: boolean[], h: Here): Verdict {
  const spot = /[\\/]/.test(first) ? look(first, h) : null
  if (spot !== null && (spot === 'outside' || !spot.inside)) return ask('It starts a program outside the folder of this chat.')
  if (spot !== null) return arguments_(runs(exact([`./${spot.shown}`, ...args]), 'It starts a program from this folder.'), args, wild, -1, h)
  const name = first.toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '')
  if (args.length === 1 && /^(-v|-V|--version)$/.test(args[0]!) && /^(node|npm|npx|bun|deno|python3?|py|pip3?|git|uv|gcc|g\+\+|clang|make|cmake|javac?|ruby|php)$/.test(name)) return planted(h) ?? READ
  // For these, a file of the project decides which version starts, and where that lies.
  if (args.length === 1 && /^(-v|-V|--version)$/.test(args[0]!) && /^(yarn|pnpm|cargo|rustc|dotnet)$/.test(name)) return runs(exact([name, ...args]))
  if (name === 'git') return git(args, wild, h)
  if (name === 'rg') { const p = parse(args, wild, RG); const v = settle(p, h, READ); return v === READ ? rg(args, wild, p!, h) ?? READ : v }
  const code = inline(name, args)
  let v = known(name, args, h)
  if (v.risk === 'read') return worse(v, planted(h))
  // npx starts what the project has already installed, and only downloads the rest.
  if (name === 'npx' && args[0] && /^[\w][\w.-]*$/.test(args[0]) && installed(args[0], h)) v = runs(CHECKS.has(args[0]) ? plainly(['npx', ...args], 2) : exact(['npx', ...args]))
  return arguments_(v, args, wild, code, h)
}
/** Whether npx finds this program without a download. It looks in the nearest folder that has packages of its own, not always in the top one. */
function installed(name: string, h: Here): boolean {
  for (let d = h.at; ; d = path.dirname(d)) {
    if (existsSync(path.join(d, 'package.json')) || existsSync(path.join(d, 'node_modules')) || d === h.place.root || path.dirname(d) === d) return existsSync(path.join(d, 'node_modules', '.bin', name))
  }
}
/** On Windows a file called node.cmd in the folder would be started in place of the real one. */
function planted(h: Here): Verdict | null {
  return h.kind === 'powershell' && [h.at, h.from, h.place.root].some((d) => ['exe', 'cmd', 'bat', 'com'].some((e) => existsSync(path.join(d, `node.${e}`)))) ? ask('It could start a program from this folder.') : null
}

const OUTSIDE = /(^|[^\w.])([a-z]:[\\/]|\.\.[\\/]|~[\\/])|\b(homedir|userprofile|expanduser)\b/i
/** The arguments of a program that runs something. They can hold paths in many forms, so every word is looked at. */
function arguments_(v: Verdict, args: string[], wild: boolean[], code: number, h: Here): Verdict {
  if (v.runs && args.some((a) => /(^|[:_-])(deploy|publish|release|upload|ship)([:_-]|$)/i.test(a))) return ask(SENDS)
  if (v.runs && args.some((a) => /^--host\b|(^|[=:/])0\.0\.0\.0/.test(a) || (a === 'http.server' && !args.some((b) => /^(-b|--bind)/.test(b))))) return ask('Other computers on your network could reach it.')
  for (const [i, a] of args.entries()) {
    if (i === code) { const r = short(a); if (r) return r; continue }
    if (/(^|=)[a-z][a-z+.-]+:\/\//i.test(a)) return ask('It goes to an address on the internet.')
    // --out=file and lists such as a,b hold paths too, and so does -Ifolder.
    for (const name of new Set([a, ...a.split(/[=,]/), ...(/^-[A-Za-z]./.test(a) ? [a.slice(2)] : [])])) {
      // `test:unit` and `localhost:3000` are names, and in `tests/a.py::one` only the first part is a file.
      if (!name || name === '-' || /^-+[\w-]*$/.test(name) || /^[\w@][\w@.-]+(:[\w@.*-]+)+$/.test(name)) continue
      const r = word({ text: name.replace(/::[\w:[\]-]+$/, '').replace(/(^|\/)\.\.\.$/, '$1.'), kind: 'path', wild: wild[i]! || /[*?[]/.test(name) }, h)
      if (r) return r
    }
    if (v.runs && OUTSIDE.test(a)) return ask('It seems to reach outside the folder of this chat.')
  }
  return v
}

/** Where the program text is in `node -e "..."` and the like, or -1. */
function inline(name: string, args: string[]): number {
  const flag = /^(node|bun|deno)$/.test(name) ? /^(-e|-p|-pe|--eval|--print|eval)$/ : /^py(thon)?3?$/.test(name) ? /^-c$/ : /^(ruby|perl|lua|rscript)$/.test(name) ? /^-e$/ : name === 'php' ? /^-r$/ : null
  const i = flag ? args.findIndex((a) => flag.test(a)) : -1
  return i >= 0 && i + 1 < args.length ? i + 1 : -1
}
/** Looks through a short program for what should be asked even where the project's own code may run. It finds the plain cases. */
function short(code: string): Verdict | null {
  if (/\b(https?|wss?|ftp):\/\/(?!localhost|127\.0\.0\.1)/i.test(code)) return ask('It goes to an address on the internet.')
  if (/\b(child_process|subprocess|execSync|spawnSync|os\.(system|popen|exec\w*|spawn\w*)|Bun\.(spawn\w*|\$)|Deno\.Command|shell_exec|proc_open)\b/.test(code)) return ask('It starts other programs.')
  if (/\b(eval|exec|fromCharCode|base64|b64decode)\b(?!:)/.test(code.replace(/\.exec\(/g, '('))) return ask('It builds its program while it runs, so the app can\'t read it.')
  if (OUTSIDE.test(code) || /['"`]\.\.['"`]|['"`]\/(etc|home|root|usr|var|tmp|mnt|opt|proc|sys|dev|Users|Library|Applications|Volumes|[a-z])(\/|['"`])/.test(code)) return ask('It seems to reach outside the folder of this chat.')
  const words = code.split(/['"`\s(),;]+/)
  if (words.some((w) => w && !/^(process|import\.meta|Bun|Deno)\.env/.test(w) && isSecret(w))) return ask('It may open a file with passwords or keys.')
  if (words.some((w) => /(^|[\\/])\.git([\\/]|$)/.test(w))) return ask('It touches the inside of git.')
  return null
}

function known(name: string, args: string[], h: Here): Verdict {
  const all = exact([name, ...args])
  const sub = args[0]?.toLowerCase() ?? ''
  const flags = args.filter((a) => a.startsWith('-'))
  if (CHECKS.has(name)) return runs(plainly([name, ...args], 1))
  if (BUILDS.has(name)) return runs(inline(name, args) >= 0 ? null : all)
  switch (name) {
    case 'node': case 'deno': case 'bun': case 'python': case 'python3': case 'py':
      if (name.startsWith('py') && sub === '-m') return args[1] === 'pip' ? ask(NET, all) : args[1] ? runs(CHECKS.has(args[1]) ? plainly([name, ...args], 3).replace(/^(\w+) -m$/, all) : all) : runs(null)
      if (name === 'bun' || name === 'deno') { if (/^(install|i|add|x|create|update|upgrade|publish|cache|jsr:|npm:)/.test(sub)) return ask(NET); return /^(run|test|task)$/.test(sub) ? runs(all) : runs(null) }
      if (name === 'node' && sub === '--test') return runs(plainly([name, ...args], 2))
      return args[0] && !args[0].startsWith('-') ? runs(all) : runs(null)
    case 'npm': case 'pnpm': case 'yarn': return npm(name, args, h)
    case 'npx': case 'bunx': case 'uvx': return ask(NET, sub && !sub.startsWith('-') ? all : null)
    case 'pip': case 'pip3': return /^(list|show|freeze)$/.test(sub) && flags.length === 0 ? READ : ask(NET, /^(install|uninstall)$/.test(sub) ? all : null)
    case 'uv': return sub === 'run' ? (flags.some((f) => /^--(with|from|index|extra-index|default-index|find-links|script|python|directory|project)/.test(f)) ? ask(NET, all) : runs(all)) : /^(sync|venv|lock)$/.test(sub) ? ask(NET, all) : ask(NET)
    case 'cargo': return /^(build|b|check|c|test|t|fmt|clippy|bench|doc)$/.test(sub) ? runs(plainly([name, ...args], 2)) : /^(run|r)$/.test(sub) ? runs(all) : ask(NET)
    case 'go': return /^(build|test|vet|fmt)$/.test(sub) ? runs(plainly([name, ...args], 2)) : sub === 'run' ? (args.some((a) => a.includes('@')) ? ask(NET) : runs(all)) : sub === 'version' && args.length === 1 ? runs(all) : ask(NET)
    case 'dotnet': return /^(build|test|format|clean)$/.test(sub) ? runs(plainly([name, ...args], 2)) : sub === 'run' ? runs(all) : ask(NET)
  }
  return ask('The app doesn\'t know this program.')
}

const QUIET = /^(-s|--silent|--if-present|--quiet|-q|--no-audit|--no-fund|--no-progress|--no-color|--loglevel=\w+|-ws|--workspaces)$/
function npm(name: string, args: string[], h: Here): Verdict {
  const end = args.indexOf('--')
  const own = (end < 0 ? args : args.slice(0, end)).filter((a) => !QUIET.test(a))
  // `-w packages/web` chooses a part of the project.
  const w = own.findIndex((a) => /^(-w|--workspace)$/.test(a))
  const part = w >= 0 ? own.splice(w, 2)[1] : own.find((a) => a.startsWith('--workspace='))?.slice(12)
  const words = own.filter((a) => !a.startsWith('--workspace='))
  const sub = words[0]?.toLowerCase() ?? ''
  if (sub.startsWith('-')) return ask(UNKNOWN)
  const rest = words.slice(1)
  const key = (k: string): string => (part ? `${k} -w ${part}` : k)
  // A file of the project can say which yarn or pnpm starts, so even a list is code of the project there.
  const list = name === 'npm' ? READ : runs(exact([name, ...args]))
  if (/^(ls|list|ll|why|explain)$/.test(sub)) return parse(rest, rest.map(() => false), NPM_LIST) ? list : ask(UNKNOWN)
  if (/^(root|bin|prefix)$/.test(sub) && !rest.length) return list
  if (/^(run|run-script)$/.test(sub) && !rest.length) return end < 0 && args.length === 1 ? list : ask(UNKNOWN)
  const script = /^(run|run-script)$/.test(sub) ? rest[0]! : /^(test|t|start)$/.test(sub) || (name !== 'npm' && /^(build|lint|dev|typecheck)$/.test(sub)) ? '' : null
  if (script !== null) {
    if (script.startsWith('-')) return ask(UNKNOWN)
    // npm takes every option before `--` for itself, and some of those start other programs.
    if (name === 'npm' && rest.some((a) => a.startsWith('-'))) return ask(UNKNOWN)
    const what = script || (sub === 't' ? 'test' : sub)
    // `clean src` is not `clean dist`, and yarn and pnpm also start programs this way. For tests and the like, the words after it only choose what is checked.
    if (!/^(test|lint|check|typecheck|types|build|format|fmt)(:|$)/.test(what) && !CHECKS.has(what) && args.length > (script ? 2 : 1)) return runs(exact([name, ...args]))
    return runs(key(script ? `${name} run ${script}` : `${name} ${what}`))
  }
  if (/^(install|i|ci|add|uninstall|remove|rm|update)$/.test(sub) && !args.some((f) => /^(-g|--global|--location|--prefix)/.test(f))) return ask(NET, exact([name, ...args]))
  return ask('It can reach the internet or your accounts.')
}

/** A git folder of its own further down in the project, with settings that start programs. */
function startsBelow(h: Here): boolean {
  for (let d = h.at; d !== h.place.root && path.dirname(d) !== d; d = path.dirname(d)) if (existsSync(path.join(d, '.git'))) return startsPrograms(d)
  return false
}
function git(all: string[], allWild: boolean[], h: Here): Verdict {
  const from = all[0] === '--no-pager' ? 1 : 0
  const sub = all[from] ?? '', args = all.slice(from + 1), wild = allWild.slice(from + 1)
  // Any folder with a file called HEAD and a few others is a git folder, whatever its name, and its settings can start programs. A real .git comes first.
  for (let d = h.at; !existsSync(path.join(d, '.git')); d = path.dirname(d)) {
    if (h.changed || existsSync(path.join(d, 'HEAD'))) return ask(FAKE_GIT)
    if (d === h.place.root || path.dirname(d) === d) break
  }
  if (startsBelow(h)) return ask(FAKE_GIT)
  if (Object.hasOwn(GIT_SHOWS, sub)) {
    const p = parse(args, wild, GIT_SHOWS[sub]!)
    const names = p ? given(p, 'text').length > 0 : false
    const lists = p ? ['l', 'list', 'contains', 'merged', 'no-merged'].some((o) => p.options.has(o)) : false
    if ((sub === 'branch' || sub === 'tag') && !lists && names) {
      const q = parse(args, wild, GIT_WRITES[sub]!)
      return q ? settle(q, h, CHANGE) : ask(sub === 'tag' ? 'It changes the tags of the project.' : 'It can remove work from git.')
    }
    if (!p) return ask(UNKNOWN)
    if (sub === 'remote' && h.place.gitKey(h.at)) return ask('It shows the address of your online copy, and that may hold a key.')
    // Words can be versions as well as files: main..feature, HEAD~2, HEAD:src/a.ts.
    const v = settle({ ...p, words: p.words.map((w) => ({ ...w, text: w.kind === 'path' ? w.text.replace(/^[\w./~^@-]*:(?=[^:/\\])/, '') : w.text })) }, h, READ)
    if (v !== READ || !/^(log|show|diff|grep|blame)$/.test(sub)) return v
    if (sub === 'grep') { const r = withPattern(args, wild, GIT_SHOWS.grep!, p, h); if (r) return r }
    // Names and numbers of files show nothing of what is in them.
    const patch = ['p', 'patch', 'u', 'U', 'unified', 'W', 'function-context', 'word-diff', 'raw', 'c', 'L', 'S', 'G'].some((o) => p.options.has(o))
    if (!patch && (sub === 'log' || (sub !== 'grep' && ['stat', 'shortstat', 'numstat', 'name-only', 'name-status', 'summary', 'dirstat', 's', 'no-patch'].some((o) => p.options.has(o))))) return READ
    const { secrets, whole } = h.place.scan()
    if (!whole) return ask('There are too many files here to look for passwords and keys first.')
    // After `git add` in the same line, git knows more files than now.
    return secrets.length && (h.changed || (h.place.tracked(secrets, h.at) ?? secrets).length) ? ask(SECRETS) : READ
  }
  if ((sub === 'stash' || sub === 'worktree') && args.length === 1 && args[0] === 'list') return READ
  if (sub === 'config' && args.length === 2 && args[0] === '--get' && GIT_CONFIG.test(args[1]!)) return READ
  if (sub === 'reflog' && !args.length) return READ
  if (Object.hasOwn(GIT_WRITES, sub)) {
    const p = parse(args, wild, GIT_WRITES[sub]!)
    const v = settle(p, h, CHANGE)
    return v === CHANGE && sub === 'mv' ? moved(given(p!, 'path').slice(0, -1), h) ?? CHANGE : v
  }
  switch (sub) {
    case 'commit': {
      const p = parse(args, wild, GIT_COMMIT)
      const v = p?.options.has('amend') ? ask('It replaces your last commit.') : p?.options.has('n') || p?.options.has('no-verify') ? ask('It skips the checks that this project does before a commit.') : runs('git commit', 'It saves a commit in your project.')
      return settle(p, h, v)
    }
    case 'switch': return parse(args, wild, GIT_SWITCH) ? runs('git switch', 'It changes the branch you are on.') : ask('It can throw away unsaved changes.')
    case 'remote': return ask('It changes where the project is sent.')
    case 'stash': return ask('It puts your unsaved changes aside.')
    case 'push': return args.some((a) => a === '--dry-run' || a === '-n') ? runs(exact(['git', ...all]), 'It asks your online copy what would be sent, and runs the checks of this project for that.') : ask('It sends your code to another computer.')
    case 'pull': case 'fetch': case 'clone': case 'submodule': return ask('It downloads from the internet.')
    case 'reset': case 'checkout': case 'restore': case 'clean': case 'rebase': case 'rm': return ask('It can throw away unsaved changes.')
  }
  return ask('It can change how git works here.')
}
