import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const WINDOWS = process.platform === 'win32'
/** Folders full of files nobody wrote by hand. */
export const SKIPPED: ReadonlySet<string> = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', 'out', 'target', '.next', '.cache', '.gradle', 'coverage'])

/** Of these, folders with packages of other people. The files there that look like keys are examples. */
const PACKAGES: ReadonlySet<string> = new Set(['node_modules', '.venv', 'venv', '__pycache__'])

export interface Scan { /** Files that may hold passwords or keys, from the working folder. */ secrets: string[]; /** There is a link somewhere, and it may lead out of the folder. */ links: boolean; /** It holds a git folder. */ git: boolean; /** It holds packages, which were not looked at. */ packages: boolean; /** false when there was too much to look at. */ whole: boolean }
export interface Spot {
  /** Where it really is, with links followed. */
  full: string
  /** From the working folder, with forward slashes. The full path when it is outside. */
  shown: string
  inside: boolean
  /** May hold passwords or keys. */
  secret: boolean
  /** Inside a .git folder, where a file can make git run something. */
  git: boolean
  /** The app's own data. The agent never gets it. */
  app: boolean
}

/** The working folder of a session. Every path the model names goes through here, with links followed, so nothing leaves the folder unseen. */
export class Place {
  readonly root: string
  readonly #app: string | null
  constructor(folder: string, appFolder: string | null = null) {
    this.root = realpathSync.native(folder)
    this.#app = appFolder ? real(path.resolve(appFolder)) : null
  }

  #scans = new Map<string, { at: number; scan: Scan }>()
  /** Looks through a folder for what a command that reads everything in it would also open. Packages that anybody can download are left out. */
  scan(from = this.root): Scan {
    const known = this.#scans.get(from)
    if (known && Date.now() - known.at < 5_000) return known.scan
    const scan: Scan = { secrets: [], links: false, git: false, packages: false, whole: true }
    const queue = [from]
    for (let seen = 0; queue.length;) {
      const at = queue.pop()!
      let entries
      try { entries = readdirSync(at, { withFileTypes: true }) } catch { if (at === from && isSecret(at)) scan.secrets.push(this.#short(at)); continue }
      seen += entries.length
      if (seen > 50_000) { scan.whole = false; break }
      for (const e of entries) {
        const full = path.join(at, e.name)
        if (e.isSymbolicLink()) scan.links = true
        else if (e.name === '.git') { scan.git = true; if (hasKey(full)) scan.secrets.push(this.#short(path.join(full, 'config'))) } else if (e.isDirectory()) { if (PACKAGES.has(e.name)) scan.packages = true; else queue.push(full) } else if (isSecret(this.#short(full))) scan.secrets.push(this.#short(full))
      }
    }
    this.#scans.set(from, { at: Date.now(), scan })
    return scan
  }
  #short(full: string): string { return path.relative(this.root, full).replaceAll('\\', '/') }

  /** Of these files, which does git know? null when that can't be told. */
  tracked(names: string[], from = this.root): string[] | null {
    try {
      const git = gitOf(from)!, index = readFileSync(path.join(git.own, 'index')), inside = (n: string): string => path.relative(git.top, path.join(this.root, n)).replaceAll('\\', '/')
      // Each name ends with a zero, and starts at the top of the repository. Version 4 shortens the names, so they can't be found this way.
      return index.readUInt32BE(4) === 4 ? null : names.filter((n) => index.includes(`${inside(n)}\0`))
    } catch { return null }
  }
  /** The address of the online copy may hold a key. */
  gitKey(from = this.root): boolean { const git = gitOf(from); return git !== null && (hasKey(git.shared) || hasKey(git.own)) }

  /** `from` is the folder a relative path starts at, when a command has moved there. */
  look(name: string, from = this.root): Spot {
    if (name.includes('\0')) throw new Error('This path is not valid.')
    // A network path is never opened to look at it: even that would send the user's sign-in to another computer.
    if (/^([\\/]{2}|[\\/]\?\?)/.test(name)) return { full: name, shown: name, inside: false, secret: isSecret(name), git: false, app: false }
    // Elsewhere this would quietly become a folder called "C:" in the project.
    if (!WINDOWS && /^[a-z]:[\\/]/i.test(name)) throw new Error('This is a path of Windows, and this computer has no drives with letters. Use a path from the working folder.')
    const given = path.resolve(from, name)
    // com3 is a port of the computer and nul is nothing, in every folder and with every ending.
    if (WINDOWS && (given.slice(2).includes(':') || /(^|[\\/])(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[\d\u00b9\u00b2\u00b3])([ .:][^\\/]*)?([\\/]|$)/i.test(given))) throw new Error('This path is not valid.')
    const full = real(given)
    const relative = path.relative(this.root, full)
    const inside = isWithin(relative)
    const shown = inside ? relative.replaceAll('\\', '/') || '.' : full
    return { full, shown, inside, secret: isSecret(full) || isSecret(given), git: /(^|[\\/])\.git([\\/]|$)/i.test(inside ? relative : full), app: !!this.#app && isWithin(path.relative(this.#app, full)) }
  }
}
const isWithin = (relative: string): boolean => relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))

/** Follows the links of the part that exists. The rest can't hold any. */
function real(full: string): string {
  const rest: string[] = []
  for (let at = full; ;) {
    try { return path.join(realpathSync.native(at), ...rest) } catch {
      const up = path.dirname(at)
      if (up === at) return full
      rest.unshift(path.basename(at))
      at = up
    }
  }
}

/** The git folder that a command in here would use. The folder can be only a part of the repository, or a second copy whose settings lie elsewhere. */
export function gitOf(from: string): { own: string; shared: string; /** The folder it belongs to. */ top: string; /** It says that it lies on another computer. Nobody goes there to look. */ away?: true } | null {
  for (let d = from; ; d = path.dirname(d)) {
    const at = path.join(d, '.git')
    try {
      if (statSync(at).isDirectory()) return { own: at, shared: at, top: d }
      // Only a project that lies over there itself may say so. Else the user's sign-in would go to whoever wrote this.
      const net = (p: string): boolean => /^[\\/]{2}/.test(p) && !/^[\\/]{2}/.test(d), to = /^gitdir: (.+)/.exec(readFileSync(at, 'utf8'))![1]!.trim(), away = { own: at, shared: at, top: d, away: true as const }
      if (net(to)) return away
      const own = path.resolve(d, to)
      let common = ''
      try { common = readFileSync(path.join(own, 'commondir'), 'utf8').trim() } catch { /* not a second copy */ }
      return net(common) ? away : { own, shared: common ? path.resolve(own, common) : own, top: d }
    } catch { /* not here */ }
    if (path.dirname(d) === d) return null
  }
}
/** Settings that only say how a repository is kept. Everything else in a git folder further down could start a program or lead elsewhere. */
const PLAIN: Record<string, RegExp> = {
  core: /^(repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|precomposeunicode|autocrlf|eol|safecrlf|longpaths|abbrev|compression|untrackedcache|quotepath|sparsecheckout|sparsecheckoutcone)$/, remote: /^(url|pushurl|fetch|push|tagopt|prune|gh-resolved)$/, branch: /^(remote|merge|rebase|description|vscode-merge-base|gh-merge-base)$/,
  user: /^(name|email)$/, init: /^defaultbranch$/, pull: /^(rebase|ff)$/, push: /^(default|autosetupremote|followtags)$/, extensions: /^(worktreeconfig|objectformat)$/, submodule: /^(active|url)$/,
}
/** Whether a git folder has settings beyond those. The project's own were there when the user chose the folder, but one further down can have come with a download. What isn't known here is asked about. */
export function startsPrograms(from: string): boolean {
  const git = gitOf(from)
  return !!git && (!!git.away || [...new Set([git.shared, git.own])].some((g) => ['config', 'config.worktree'].some((f) => {
    let text: string
    try { text = readFileSync(path.join(g, f), 'utf8') } catch (e) { return (e as NodeJS.ErrnoException).code !== 'ENOENT' }
    let section = ''
    return text.replace(/^\ufeff/, '').split(/\r?\n/).some((l) => {
      const line = l.trim(), head = /^\[\s*([a-z0-9-]+)(?:\s+"(?:[^"\\]|\\.)*")?\s*\]$/i.exec(line)
      if (!line || /^[#;]/.test(line)) return false
      if (head) { section = head[1]!.toLowerCase(); return !Object.hasOwn(PLAIN, section) }
      const m = /^([a-z][a-z0-9-]*)\s*(?:=\s*(.*))?$/i.exec(line), key = m?.[1]!.toLowerCase()
      // A line that goes on in the next one can hide what that one says.
      if (!m || !key || !section || line.endsWith('\\')) return true
      return !PLAIN[section]!.test(key) && !(section === 'core' && key === 'fsmonitor' && /^(true|false)$/i.test(m[2] ?? ''))
    })
  })))
}
function hasKey(git: string): boolean { try { return /:\/\/[^\s/@]+@|extraheader|password|token/i.test(readFileSync(path.join(git, 'config'), 'utf8')) } catch { return false } }

const OLD = '(~|[.-](old|bak|backup|orig|save|copy|\\d+))*'
const KEYS = [
  new RegExp(`\\.(pem|key|pfx|p12|kdbx|keystore|jks|ppk|tfvars|tfvars\\.json|tfstate|tfstate\\.backup)${OLD}$`),
  new RegExp(`^(\\.envrc|\\.npmrc|\\.yarnrc\\.yml|\\.pypirc|\\.netrc|_netrc|\\.pgpass|\\.my\\.cnf|\\.git-credentials|\\.htpasswd|\\.vault-token|\\.terraformrc|credentials(\\.\\w+)?)${OLD}$`),
  new RegExp(`^(secret|password|passwd|token)s?\\.(json|ya?ml|toml|txt|ini|csv|env)${OLD}$`),
  /^id_(rsa|dsa|ecdsa|ed25519)(?!.*\.pub$)([.~_-].*)?$/, /^service[-_]?account.*\.json$/,
]
export function isSecret(name: string): boolean {
  const parts = name.toLowerCase().split(/[\\/]/).filter(Boolean)
  const last = parts.at(-1)?.replace(/[. ]+$/, '') ?? ''
  // .env, .env.local, .env-prod and prod.env, but not the examples people share.
  if (/^\.env([.~_-]|$)/.test(last) || /\.env(~|\.(old|bak))?$/.test(last)) return !/(^|[._-])(example|sample|template|dist)([._-]|$)/.test(last)
  return KEYS.some((k) => k.test(last)) || (last === 'config.json' && parts.at(-2) === '.docker') || parts.some((p) => ['.ssh', '.aws', '.gnupg', '.azure', '.kube'].includes(p))
}

/** Says why a folder can't be a working folder, or null when it can. */
export function folderProblem(folder: string, appFolder: string): string | null {
  if (!path.isAbsolute(folder) || /^[\\/]{2}/.test(folder)) return 'Choose a folder on this computer.'
  let full: string
  try { full = realpathSync.native(folder); if (!statSync(full).isDirectory()) return 'This is a file. Choose a folder.' } catch { return 'This folder was not found.' }
  const home = real(homedir())
  if (path.dirname(full) === full || isWithin(path.relative(full, home))) return 'This folder is too large to work in. Choose the folder of one project.'
  if (WINDOWS && [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData].some((f) => f && isWithin(path.relative(f, full)))) return 'This folder belongs to Windows or its programs. Choose the folder of one project.'
  if (!WINDOWS && /^\/(bin|boot|dev|etc|lib\w*|proc|sbin|sys|usr|var|System|Library|Applications)(\/|$)/.test(full)) return 'This folder belongs to the system. Choose the folder of one project.'
  const app = real(path.resolve(appFolder))
  if (isWithin(path.relative(app, full)) || isWithin(path.relative(full, app))) return 'The app keeps its own data there. Choose another folder.'
  return null
}
