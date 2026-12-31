import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { split, type ShellKind } from '../agent/lines.ts'
import type { Place } from '../agent/place.ts'
import { repoOf } from './repo.ts'
import { showsKey, stepOf, type AccountStep, type Reading, type Repo } from './steps.ts'

/** Programs in front of the real one. */
const FRONT = /^(sudo|doas|time|nohup|nice|env|exec|command|start|start-process|saps|call|xargs|winpty|timeout|cross-env|dotenv|then|do|else|if|while|!)$/i
const RUNNERS = /^(npx|bunx|pnpx|uvx|pipx)$/i, SHELLS = /^(cmd|bash|sh|zsh|dash|fish|powershell|pwsh|wsl|iex|invoke-expression|eval|concurrently|run-s|run-p)$/i
const bare = (word: string): string => word.replaceAll('\\', '/').split('/').at(-1)!.toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '')
/** So many files are read for one command, and so deep. */
const FILES = 40, DEEP = 5, LARGE = 1_000_000

/** What a command would do in the user's accounts. `held`: some of it stands in a script or behind another program. `reads`: all it does is look, at a service the app knows. */
export interface Found { steps: AccountStep[]; never: string | null; reads: boolean; held: boolean }
interface Trip { at: string; kind: ShellKind; seen: Set<string>; deep: number; place: Place | null }

/** One command of a line, with everything it starts, as far as that can be read. */
export function inCommand(words: string[], at: string, kind: ShellKind, place: Place | null): Found { return visit(words, { at, kind, place, seen: new Set(), deep: 0 }) }

const NONE: Found = { steps: [], never: null, reads: false, held: false }
const join = (all: Found[], held = false): Found => ({ steps: all.flatMap((f) => f.steps), never: all.find((f) => f.never)?.never ?? null, reads: false, held: held || all.some((f) => f.held) })
const asFound = (r: Reading): Found | null => (r === null ? null : r === 'read' ? { ...NONE, reads: true } : 'never' in r ? { ...NONE, never: r.never } : { ...NONE, steps: [r] })

function visit(words: string[], t: Trip): Found {
  let w = words
  while (w.length && (/^\w+\+?=/.test(w[0]!) || w[0] === '&' || w[0] === '.')) w = w.slice(1)
  if (!w.length || t.deep > DEEP) return NONE
  const first = bare(w[0]!), rest = w.slice(1)
  if (FRONT.test(first)) {
    let i = rest.findIndex((x) => !x.startsWith('-') && !/^\w+=/.test(x) && !/^\d+[smh]?$/.test(x))
    // Start-Process gh -ArgumentList "repo delete x"
    if (/^(start-process|saps|start)$/.test(first)) return i < 0 ? NONE : join([visit(rest.filter((x) => !/^-(filepath|argumentlist|args|wait|nonewwindow|verb|windowstyle)$/i.test(x)).flatMap((x) => x.split(/[\s,]+/)).filter(Boolean), deeper(t))], true)
    if (first === 'xargs') i = rest.findIndex((x) => !x.startsWith('-'))
    return i < 0 ? NONE : join([visit(rest.slice(i), deeper(t))], true)
  }
  if (SHELLS.test(first)) {
    const file = rest.find((x) => !/^[-/]/.test(x)), inner = rest.filter((x) => !/^(\/[a-z]|-[a-z]+)$/i.test(x)).join(' ')
    const script = file && /\.(sh|bash|zsh|ps1|cmd|bat)$/i.test(file) ? inFile(file, t) : NONE
    return join([script, inText(inner, { ...deeper(t), kind: /^(powershell|pwsh|iex|invoke-expression)$/.test(first) ? 'powershell' : 'bash' })], true)
  }
  if (RUNNERS.test(first)) { const i = rest.findIndex((x) => !x.startsWith('-')); if (i >= 0) return join([visit([rest[i]!.replace(/(?<=.)@[\w.^~-]+$/, ''), ...rest.slice(i + 1)], deeper(t))], true); return NONE }
  if (/^(npm|pnpm|yarn|bun)$/.test(first)) { const f = byPackage(first, rest, t); if (f) return f }
  if (/^(uv|poetry|pipenv|hatch|rye)$/.test(first) && rest[0] === 'run') { const i = rest.findIndex((x, n) => n > 0 && !x.startsWith('-')); return i > 0 ? join([visit(rest.slice(i), deeper(t))], true) : NONE }
  if (/^py(thon)?[\d.]*$/.test(first) && rest[0] === '-m' && rest[1]) return visit(rest.slice(1), t)
  if (/^g?make$/.test(first)) return byMake(rest, t)
  const known = asFound(stepOf(w[0]!, rest, repoOf(t.at)))
  if (known) return t.deep ? { ...known, held: true } : known
  // A program text or a script of the project.
  const code = rest.findIndex((x) => /^(-e|-p|-pe|--eval|--print|-c|-r|eval)$/.test(x))
  if (/^(node|bun|deno|python[\d.]*|py|ruby|perl|php|lua|osascript)$/.test(first)) return join([...(code >= 0 && rest[code + 1] ? [inCode(rest[code + 1]!, t, null)] : []), ...rest.filter((x) => !x.startsWith('-')).slice(0, 2).map((x) => inFile(x, t))], true)
  if (/[\\/]/.test(w[0]!) || /\.(sh|ps1|cmd|bat|py|js|mjs|cjs|ts|rb|pl)$/i.test(w[0]!)) return inFile(w[0]!, t)
  return NONE
}
const deeper = (t: Trip): Trip => ({ ...t, deep: t.deep + 1 })

/** Scripts of package.json, with those that run before and after. null: it is no script, but a command of the program itself. */
function byPackage(first: string, rest: string[], t: Trip): Found | null {
  const w = rest.findIndex((x) => /^(-w|--workspace|--filter|-C|--dir|--cwd|--prefix)$/.test(x)), args = rest.filter((x, i) => !x.startsWith('-') && (w < 0 || i !== w + 1))
  if (/^(exec|x|dlx)$/.test(args[0] ?? '')) return join([visit(args.slice(1).map((x, i) => (i ? x : x.replace(/(?<=.)@[\w.^~-]+$/, ''))), deeper(t))], true)
  const name = /^(run|run-script)$/.test(args[0] ?? '') ? args[1] : /^(test|t|start|stop|restart)$/.test(args[0] ?? '') ? (args[0] === 't' ? 'test' : args[0]) : first !== 'npm' ? args[0] : undefined
  const from = w >= 0 && rest[w + 1] ? [path.resolve(t.at, rest[w + 1]!), t.at] : [t.at]
  const kept = from.map((d) => scriptsAbove(d, t)).find((s) => s && (name === undefined || Object.hasOwn(s.scripts, name)))
  // `npm publish` also runs what the project hung onto it.
  const own = asFound(stepOf(first, rest, { branch: null, remotes: new Map() }))
  if (!name || !kept || !Object.hasOwn(kept.scripts, name)) return own ?? (name === undefined ? null : NONE)
  const key = `${kept.at}#${name}`
  if (t.seen.has(key)) return NONE
  t.seen.add(key)
  return join([`pre${name}`, name, `post${name}`].flatMap((n) => (Object.hasOwn(kept.scripts, n) ? [marked(inText([kept.scripts[n]!, ...(n === name ? rest.slice(rest.indexOf('--') + 1 || rest.length) : [])].join(' '), { ...deeper(t), at: kept.at, kind: 'bash' }), `the script “${n}” of package.json`)] : [])), true)
}
const marked = (f: Found, script: string): Found => ({ ...f, held: true, steps: f.steps.map((s) => (s.script ? s : { ...s, script })) })
function scriptsAbove(from: string, t: Trip): { at: string; scripts: Record<string, string> } | null {
  for (let d = from; ; d = path.dirname(d)) {
    const text = readText(path.join(d, 'package.json'))
    if (text !== null) { try { const { scripts } = JSON.parse(text) as { scripts?: Record<string, unknown> }; return { at: d, scripts: Object.fromEntries(Object.entries(scripts ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')) } } catch { return null } }
    if (d === t.place?.root || path.dirname(d) === d) return null
  }
}
function byMake(rest: string[], t: Trip): Found {
  const at = rest.findIndex((x) => /^(-f|--file)$/.test(x)), file = at >= 0 ? rest[at + 1] : ['GNUmakefile', 'makefile', 'Makefile'].find((f) => readText(path.join(t.at, f)) !== null), text = file ? readText(path.resolve(t.at, file)) : null
  if (text === null) return NONE
  const rules = new Map<string, { needs: string[]; lines: string[] }>()
  let now: { needs: string[]; lines: string[] } | null = null, first: string | undefined
  for (const l of text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const head = /^([\w./ -]+?)\s*::?(?!=)\s*([^#;]*)/.exec(l)
    if (/^\t/.test(l)) now?.lines.push(l.trim().replace(/^[@+-]+/, ''))
    else if (head) { now = { needs: head[2]!.split(/\s+/).filter(Boolean), lines: [] }; for (const n of head[1]!.split(/\s+/)) { rules.set(n, now); if (!n.startsWith('.')) first ??= n } }
  }
  const todo = rest.filter((x, i) => !x.startsWith('-') && !x.includes('=') && (at < 0 || i !== at + 1)), done = new Set<string>(), all: Found[] = []
  for (const q = todo.length ? [...todo] : first ? [first] : []; q.length;) {
    const n = q.pop()!, r = rules.get(n)
    if (!r || done.has(n)) continue
    done.add(n); q.push(...r.needs)
    all.push(marked(join(r.lines.map((l) => inText(l, { ...deeper(t), kind: 'bash' }))), `the rule “${n}” of ${file}`))
  }
  return join(all, true)
}

/** Lines for a shell. What can't be cut safely is searched for the plain words. */
function inText(text: string, t: Trip): Found {
  const parts = split(text, t.kind)
  if (typeof parts === 'string') return loose(text, repoOf(t.at))
  let at = t.at
  const all: Found[] = []
  for (const p of parts) {
    if (/^(cd|chdir|sl|set-location|pushd)$/i.test(p.words[0] ?? '') && p.words[1]) { at = path.resolve(at, p.words[1]); continue }
    all.push(visit(p.words, { ...t, at }))
  }
  return join(all, true)
}

/** A file of the project. Only files inside the folder are opened. */
function inFile(name: string, t: Trip): Found {
  if (/^[a-z]{2,}:\/\//i.test(name)) return NONE
  const base = path.resolve(t.at, name)
  const full = [base, ...['.js', '.mjs', '.cjs', '.ts', '.py', '/index.js', '/index.ts'].map((e) => base + e)].find((f) => { try { return statSync(f).isFile() } catch { return false } })
  if (!full || t.seen.has(full) || t.seen.size > FILES) return NONE
  let inside = false
  try { const s = t.place?.look(full); inside = !!s?.inside && !s.secret && !s.app } catch { /* a name that can't be */ }
  if (!inside) return NONE
  t.seen.add(full)
  const text = readText(full)
  if (text === null) return NONE
  const shown = path.relative(t.place!.root, full).replaceAll('\\', '/'), ends = path.extname(full).toLowerCase(), shell = /^#!.*\b(ba|z|da|k)?sh\b/.test(text) || ['.sh', '.bash', '.zsh', '.cmd', '.bat'].includes(ends)
  if (!shell && ends !== '.ps1') return marked(inCode(text, deeper(t), full), shown)
  const kind: ShellKind = ends === '.ps1' ? 'powershell' : 'bash', lines = text.replace(/[\\^`]\r?\n/g, ' ').split(/\r?\n/).filter((l) => !/^\s*(#|::|rem\b)/i.test(l)).map((l) => l.trim().replace(/^@/, '')).map((l) => (ends === '.cmd' || ends === '.bat' ? l.replaceAll('\\', '/') : l)).filter(Boolean)
  return marked(join(lines.slice(0, 2_000).map((l) => inText(l, { ...deeper(t), kind }))), shown)
}
/** Other places that change something out there. */
const REACHES: [RegExp, Pick<AccountStep, 'deed' | 'wants' | 'at' | 'what' | 'did'>][] = [
  [/api\.github\.com[^\n]{0,400}\b(POST|PUT|PATCH|DELETE)\b|\b(POST|PUT|PATCH|DELETE)\b[^\n]{0,400}api\.github\.com|\boctokit\b[^\n]*\.(create|update|delete|add|merge|remove)\w*\(/i, { deed: 'change', wants: 'change', at: 'GitHub', what: 'Changes something on GitHub.', did: 'Changed something on GitHub.' }],
  [/\b(nodemailer|smtplib|sendmail|sendgrid|mailgun|Net::SMTP|yagmail)\b|Send-MailMessage/i, { deed: 'send', wants: 'send', at: 'mail', what: 'Sends mail.', did: 'Sent mail.' }],
]
/** Code of the project: commands stand in it as text or as lists, such as spawn('gh', ['repo', 'delete']). */
function inCode(text: string, t: Trip, file: string | null): Found {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, ' ').split(/\r?\n/).filter((l) => !/^\s*(\/\/|#|\*)/.test(l)).join('\n')
  const all = [loose(code, repoOf(t.at))]
  for (const [r, s] of REACHES) if (r.test(code)) all.push({ ...NONE, steps: [{ ...s, names: [], unsure: true }] })
  if (file) {
    // What it loads and what it starts, as far as the names are written out.
    const near = [...code.matchAll(/(?:from|import|require\s*\(|import\s*\()\s*['"`](\.{1,2}\/[^'"`\n]+)['"`]/g)].map((m) => path.resolve(path.dirname(file), m[1]!)), started = [...code.matchAll(/['"`\s]((?:\.{0,2}[\\/])?[\w./\\-]+\.(?:sh|ps1|cmd|bat|m?js|cjs|ts|py|rb))['"`\s]/g)].map((m) => m[1]!)
    const python = file.endsWith('.py') ? [...code.matchAll(/^\s*(?:from|import)\s+([\w.]+)/gm)].map((m) => path.join(path.dirname(file), `${m[1]!.replaceAll('.', '/')}.py`)) : []
    for (const f of new Set([...near, ...started, ...python])) all.push(inFile(f, t))
    for (const m of code.matchAll(/\b(npm|pnpm|yarn)['"`,\s[]+run['"`,\s]+([\w:-]+)/g)) all.push(byPackage(m[1]!, ['run', m[2]!], deeper(t)) ?? NONE)
  }
  return join(all, true)
}
const STARTS = /(?<![\w./-])(gh|glab|git|docker|podman|npm|pnpm|yarn|cargo|twine|gem|vercel|netlify|firebase|wrangler|heroku|flyctl|fly|railway|terraform|kubectl|aws|gcloud|az|rclone|semantic-release|gh-pages|release-it|sendmail)(?:\.exe|\.cmd)?(?=[ \t'"`,[\]]+[\w:.-])/g
/** Looks for the known programs in a text that nobody can cut into words with certainty. What it finds is never sure. */
function loose(text: string, repo: Repo): Found {
  const never = showsKey(text.replace(/['"`,[\]]+/g, ' ').replace(/[ \t]+/g, ' ')), steps: AccountStep[] = [], known = new Set<string>()
  for (const m of text.matchAll(STARTS)) {
    // One line of words after the name. A list over several lines is one command too.
    const words = text.slice(m.index, m.index + 400).split(/[;|&)}]/, 1)[0]!.split(/[\s'"`,[\](){}]+/).filter((x) => x && x !== m[1]).slice(0, 24)
    const s = stepOf(m[1]!, words, repo)
    // Words in a sentence, such as "git is", are no command. For programs the app only half knows, the first word has to look like one.
    if (!s || s === 'read' || 'never' in s || (s.unsure && (/^(az|fly|railway|heroku)$/.test(m[1]!) || !/^[a-z][\w:-]*$/.test(words[0] ?? '')))) continue
    const key = `${s.at} ${s.wants} ${s.what}`
    if (!known.has(key)) { known.add(key); steps.push({ ...s, unsure: true }) }
  }
  return { steps, never, reads: false, held: true }
}
function readText(full: string): string | null {
  try { const s = statSync(full); return s.isFile() && s.size <= LARGE ? readFileSync(full, 'utf8') : null } catch { return null }
}
/** A command line that can't be cut at all. */
export const inOddLine = (text: string, at: string): Found => loose(text, repoOf(at))
