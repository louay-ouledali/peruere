import { spawn } from 'node:child_process'
import { accessSync, constants, existsSync, mkdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { BRAND } from '@app/shared'
import { isSecret } from '../agent/place.ts'
import { SPACE } from './identity.ts'
import { guarded, leadsAway, ownSettings, samePlace, shallow, type OwnSettings } from './own.ts'

/**
 * The user's own git, called without a shell and with a full path, because a project could bring a git.exe of its own.
 * Nothing in the user's project changes: new objects go into a store of the app, the index is a temporary one, and no reference is written here.
 */
const WINDOWS = process.platform === 'win32'
/** Keys are known by their shape. A file with one inside stays here, whatever its name. */
export const KEY_SHAPES = '-----BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50}|glpat-[A-Za-z0-9_-]{20}|xox[baprs]-[A-Za-z0-9-]{10}|sk-[A-Za-z0-9_-]{30}|sk_live_[A-Za-z0-9]{20}|AIza[0-9A-Za-z_-]{35}'
let found: string | null | undefined
export function gitProgram(): string | null {
  if (found !== undefined) return found
  const names = WINDOWS ? ['git.exe'] : ['git']
  for (const dir of (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter)) for (const n of names) {
    if (!path.isAbsolute(dir)) continue
    const at = path.join(dir, n)
    try { accessSync(at, constants.X_OK); if (statSync(at).isFile()) return (found = at) } catch { /* not here */ }
  }
  return (found = null)
}

interface Answer { code: number; out: Buffer; err: string }
interface How { env?: Record<string, string>; input?: string | Buffer; ms?: number; /** The user just pressed a button, so git's own sign-in window may appear. */ pressed?: boolean; most?: number; signal?: AbortSignal; /** The user's own hooks run, because this is their own step. */ hooks?: boolean }
const NOT_HERE = /could not resolve|unable to access|timed out|timeout|connection|network|unreachable|does not appear to be a git repository|no route/i
export class Offline extends Error {}

const settings = new Map<string, { at: number; own: Promise<OwnSettings> }>()
/** What the project's own settings would start. Asked once for many calls that come together. */
function ownOf(top: string): Promise<OwnSettings> {
  const known = settings.get(top)
  if (known && Date.now() - known.at < 5_000) return known.own
  const own = (async (): Promise<OwnSettings> => {
    if (leadsAway(top)) throw new Error('The settings of this project lead to another computer, so the app doesn’t open its Git. Look at .git/config.')
    const r = await start(top, ['config', '--show-scope', '--null', '--list'], {})
    if (r.code) throw new Error('The Git settings of this project can’t be read. The app needs Git 2.26 or newer.')
    const all = ownSettings(String(r.out))
    if (all.elsewhere !== undefined && !samePlace(String((await start(top, ['rev-parse', '--show-toplevel'], {})).out).trim(), top)) throw new Error('The settings of this project say that its files lie in another folder, so the app doesn’t open its Git. Look at core.worktree in .git/config.')
    return all
  })()
  own.catch(() => {})
  if (settings.size > 50) settings.clear()
  settings.set(top, { at: Date.now(), own })
  return own
}
/** Every call goes through here: a project that somebody downloaded may bring settings that name programs. */
async function call(folder: string, args: string[], how: How = {}): Promise<Answer> {
  const top = topOf(folder)
  if (!top || !gitProgram()) return start(folder, args, how)
  const g = guarded(await ownOf(top), args)
  if ('no' in g) throw new Error(g.no)
  return start(folder, [...g.before, ...shallow(args)], how)
}
async function start(folder: string, args: string[], how: How): Promise<Answer> {
  const git = gitProgram()
  if (!git) throw new Error('Git is not installed on this computer.')
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1', SSH_ASKPASS_REQUIRE: 'never', LC_ALL: 'C', ...(how.pressed ? {} : { GCM_INTERACTIVE: 'never', GIT_ASKPASS: 'false' }), ...how.env }
  // Left over from a program that started this one, they would lead git to another project.
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_PREFIX', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', ...(how.env?.GIT_INDEX_FILE ? [] : ['GIT_INDEX_FILE']), ...(how.env?.GIT_OBJECT_DIRECTORY ? [] : ['GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'])]) delete env[k]
  return new Promise((resolve, reject) => {
    const child = spawn(git, ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'core.fsmonitor=false', '-c', 'transfer.fsckObjects=true', '-c', 'core.quotePath=false', '-c', 'core.symlinks=false', '-c', 'core.protectNTFS=true', '-c', 'core.protectHFS=true', '-c', 'protocol.ext.allow=never', '-c', 'advice.detachedHead=false', ...(how.hooks ? [] : ['-c', 'core.hooksPath=/dev/null']), ...args], { cwd: folder, env, ...(how.signal ? { signal: how.signal } : {}), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    let err = '', size = 0
    const most = how.most ?? 8e6
    const late = setTimeout(() => { child.kill(); reject(new Offline('The Git place didn\'t answer in time.')) }, how.ms ?? 20_000)
    child.stdout.on('data', (d: Buffer) => { size += d.length; if (size > most) child.kill(); else out.push(d) })
    child.stderr.on('data', (d: Buffer) => { if (err.length < 8_000) err += String(d) })
    child.on('error', (e) => { clearTimeout(late); reject(e) })
    child.on('close', (code) => { clearTimeout(late); if (size > most) reject(new Error('Git gave back more than the app takes.')); else resolve({ code: code ?? 1, out: Buffer.concat(out), err }) })
    child.stdin.on('error', () => {})
    child.stdin.end(how.input)
  })
}
/** Addresses in messages may hold a name and password. */
export const bare = (text: string): string => text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1')
async function ok(folder: string, args: string[], how: How = {}): Promise<Buffer> {
  const r = await call(folder, args, how)
  if (r.code === 0) return r.out
  const line = bare(r.err).split('\n').map((l) => l.replace(/^(remote|fatal|error|warning): */i, '').trim()).filter(Boolean)
  const why = line.find((l) => /denied|rejected|declined|not allowed|protected|authentication|permission/i.test(l)) ?? line.at(-1) ?? 'Git gave no reason.'
  throw NOT_HERE.test(r.err) && !/denied|authentication|rejected/i.test(r.err) ? new Offline('The Git place can\'t be reached right now.') : new Error(`Git says: ${why.slice(0, 300)}`)
}
/** For a command whose code is an answer and no fault. */
export const run = call
/** For copies of a project and for looking at its changes. */
export const git = ok
const text = async (folder: string, args: string[], how?: How): Promise<string> => String(await ok(folder, args, how)).trim()
const maybe = async (folder: string, args: string[]): Promise<string | null> => { const r = await call(folder, args).catch(() => null); return r?.code === 0 ? String(r.out).trim() || null : null }
/** For the part that looks through what would be sent. null: git can't say, or it is too much. */
export const gitText = async (folder: string, args: string[], most?: number): Promise<string | null> => { const r = await call(folder, args, { most }).catch(() => null); return r?.code === 0 ? String(r.out) : null }
const SHA = /^[0-9a-f]{40,64}$/, PLAIN = /^[0-9a-f]{32}(-[0-9a-f]{16})?$/

/** The project a folder belongs to, looked up without git, because every session asks for it. */
export function topOf(folder: string): string | null {
  let at: string
  try { at = realpathSync.native(folder) } catch { return null }
  for (;;) { if (existsSync(path.join(at, '.git'))) return at; const up = path.dirname(at); if (up === at) return null; at = up }
}
export interface Ref { name: string; sha: string }
const OWN = new RegExp(`^refs/${SPACE}/[0-9a-f]{32}/(card|code)/[0-9a-f]{32}(-[0-9a-f]{16})?$`)
const PERSON = { GIT_AUTHOR_NAME: BRAND.name, GIT_AUTHOR_EMAIL: 'app@localhost', GIT_COMMITTER_NAME: BRAND.name, GIT_COMMITTER_EMAIL: 'app@localhost' }
const LARGEST = 5e6

/** One project of the user, seen from a team. */
export class Repo {
  readonly top: string
  /** Where the app keeps what it makes and fetches. */
  readonly #store: string
  readonly #signal: AbortSignal | undefined
  #env: Record<string, string> | null = null
  constructor(top: string, store: string, signal?: AbortSignal) { this.top = top; this.#store = store; this.#signal = signal }
  /** Everything that talks to the Git place ends with the app. */
  #far(how: How): How { return { ...how, ...(this.#signal ? { signal: this.#signal } : {}) } }
  /** Why git can't work with this project, or null. */
  async problem(): Promise<string | null> {
    if (!gitProgram()) return 'Git is not installed on this computer.'
    try { await text(this.top, ['rev-parse', '--git-dir']); return null } catch (e) { return e instanceof Error ? e.message : String(e) }
  }

  async #own(): Promise<Record<string, string>> {
    if (this.#env) return this.#env
    const objects = path.join(this.#store, 'objects')
    mkdirSync(objects, { recursive: true, mode: 0o700 })
    const theirs = path.resolve(this.top, await text(this.top, ['rev-parse', '--git-path', 'objects']))
    // A path with a separator in it has to be quoted.
    const listed = theirs.includes(path.delimiter) ? `"${theirs.replace(/[\\"]/g, '\\$&')}"` : theirs
    return (this.#env = { GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: listed })
  }
  async #inIndex<T>(run: (env: Record<string, string>) => Promise<T>): Promise<T> {
    const file = path.join(this.#store, `index-${process.pid}-${Math.random().toString(36).slice(2)}`)
    try { return await run({ ...await this.#own(), ...PERSON, GIT_INDEX_FILE: file }) } finally { rmSync(file, { force: true }); rmSync(`${file}.lock`, { force: true }) }
  }

  async places(): Promise<{ name: string; address: string }[]> {
    const out = new Map<string, string>()
    for (const l of ((await maybe(this.top, ['remote', '-v'])) ?? '').split('\n')) { const m = /^(\w[\w./-]*)\t(.*) \(push\)/.exec(l); if (m && out.size < 10) out.set(m[1]!, bare(m[2]!)) }
    return [...out].map(([name, address]) => ({ name, address }))
  }
  branch(): Promise<string | null> { return maybe(this.top, ['symbolic-ref', '--short', '-q', 'HEAD']) }
  /** The branch everybody starts from, as the Git place names it. */
  async main(place: string): Promise<string | null> {
    const head = await maybe(this.top, ['symbolic-ref', '--short', '-q', `refs/remotes/${place}/HEAD`])
    if (head) return head.slice(place.length + 1)
    for (const n of ['main', 'master', 'develop', 'trunk']) if (await maybe(this.top, ['rev-parse', '-q', '--verify', `refs/remotes/${place}/${n}`])) return n
    return null
  }
  name(): Promise<string | null> { return maybe(this.top, ['config', 'user.name']) }
  /** Makes a branch in the user's own project. Only after the user pressed a button for it. */
  async start(name: string): Promise<void> {
    await ok(this.top, ['check-ref-format', '--branch', name]).catch(() => { throw new Error('Git doesn\'t take this name for a branch. Use letters, digits and hyphens.') })
    await ok(this.top, ['switch', '-c', name], { hooks: true })
  }

  /** What is at the Git place below this name. */
  async list(place: string, below: string, pressed = false): Promise<Ref[]> {
    const lines = (await text(this.top, ['ls-remote', '--refs', place, `${below}/*`], this.#far({ ms: 25_000, pressed, most: 2e6 }))).split('\n')
    return lines.flatMap((l) => { const [sha = '', ref = ''] = l.split('\t'), name = ref.slice(below.length + 1); return SHA.test(sha) && ref.startsWith(`${below}/`) && PLAIN.test(name) ? [{ sha, name }] : [] }).slice(0, 500)
  }
  /** Brings these into the app's own store. */
  async fetch(place: string, refs: string[], pressed = false): Promise<void> {
    if (refs.length) await ok(this.top, ['fetch', '-q', '--no-write-fetch-head', '--no-tags', '--refmap=', '--no-prune', '--no-auto-gc', '--no-recurse-submodules', place, ...refs], this.#far({ env: await this.#own(), ms: 60_000, pressed }))
  }
  /** This file out of each of these commits. What is missing or too large is null. */
  async read(from: string[], file: string, most: number): Promise<(Buffer | null)[]> {
    if (!from.length) return []
    const env = await this.#own(), names = from.map((s) => `${s}:${file}`)
    // Sizes first, so nobody can fill the memory of this computer.
    const sizes = String(await ok(this.top, ['cat-file', '--batch-check=%(objecttype) %(objectsize)'], { env, input: `${names.join('\n')}\n` })).trim().split('\n')
    const fine = names.map((_, i) => { const m = /^blob (\d+)$/.exec(sizes[i] ?? ''); return !!m && Number(m[1]) <= most })
    const wanted = names.filter((_, i) => fine[i])
    const all = wanted.length ? await ok(this.top, ['cat-file', '--batch=%(objectsize)'], { env, input: `${wanted.join('\n')}\n`, most: wanted.length * (most + 100) }) : Buffer.alloc(0)
    let at = 0
    return fine.map((is) => {
      if (!is) return null
      const end = all.indexOf(10, at), size = Number(all.subarray(at, end)), data = all.subarray(end + 1, end + 1 + size)
      at = end + 2 + size
      return data
    })
  }
  /** A commit without a past that holds only these files. */
  async pack(files: Record<string, Buffer>): Promise<string> {
    const env = { ...await this.#own(), ...PERSON }
    const lines: string[] = []
    for (const [name, data] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) lines.push(`100644 blob ${await text(this.top, ['hash-object', '-w', '--stdin'], { env, input: data })}\t${name}`)
    const tree = await text(this.top, ['mktree'], { env, input: `${lines.join('\n')}\n` })
    return text(this.top, ['commit-tree', tree, '-m', 'Team cards'], { env })
  }
  /** null takes the reference away. Only names below the app's own are ever written. */
  async push(place: string, what: { ref: string; sha: string | null }[], pressed = false): Promise<void> {
    if (what.some((w) => !OWN.test(w.ref))) throw new Error('Not a place for cards.')
    if (what.length) await ok(this.top, ['push', '-q', '--force', '--no-verify', '--no-signed', '--no-follow-tags', '--recurse-submodules=no', place, ...what.map((w) => `${w.sha ?? ''}:${w.ref}`)], this.#far({ env: await this.#own(), ms: 60_000, pressed }))
  }

  /**
   * The project as the last commit has it, with these changed files, as one step on top of what the Git place already knows.
   * Files that may hold keys, large ones and ignored ones stay here. `why` says in words when no copy is possible.
   */
  async copy(place: string, files: string[]): Promise<{ sha: string; left: string[] } | { why: string }> {
    const main = await this.main(place)
    if (!main) return { why: 'This computer doesn\'t know the main branch of the Git place yet. Fetch once with Git, then the changed files can be shared.' }
    const base = await maybe(this.top, ['merge-base', 'HEAD', `refs/remotes/${place}/${main}`])
    if (!base) return { why: 'Your branch has no common past with the main branch of the Git place, so the changed files can\'t be compared.' }
    const left = files.filter((f) => { if (isSecret(f)) return true; try { const s = statSync(path.join(this.top, f)); return !s.isFile() || s.size > LARGEST } catch { return false } })
    const wanted = files.filter((f) => !left.includes(f))
    if (wanted.length) {
      const r = await call(this.top, ['check-ignore', '-z', '--stdin', '--no-index'], { input: `${wanted.join('\0')}\0` })
      const ignored = new Set(String(r.out).split('\0').filter(Boolean))
      for (const f of wanted.filter((x) => ignored.has(x))) if (!(await maybe(this.top, ['ls-files', '--', `:(literal)${f}`]))) { left.push(f); wanted.splice(wanted.indexOf(f), 1) }
    }
    return this.#inIndex(async (env) => {
      await ok(this.top, ['read-tree', 'HEAD'], { env })
      if (wanted.length) await ok(this.top, ['update-index', '--add', '--remove', '-z', '--stdin'], { env, input: `${wanted.join('\0')}\0` })
      // Commits that were never pushed may hold a key as well. Such files go out as the Git place has them.
      const all = String(await ok(this.top, ['diff-index', '--cached', '--name-only', '--no-renames', '-z', base], { env })).split('\0').filter(Boolean), secret = all.filter(isSecret)
      for (let i = 0; i < all.length; i += 80) {
        const r = await call(this.top, ['grep', '--cached', '-l', '-z', '-a', '-E', '-e', KEY_SHAPES, '--', ...all.slice(i, i + 80).map((f) => `:(top,literal)${f}`)], { env })
        if (r.code > 1) throw new Error('The changed files could not be checked for keys.')
        secret.push(...String(r.out).split('\0').filter((f) => f && !secret.includes(f)))
      }
      for (const f of secret) {
        left.push(f)
        const was = await text(this.top, ['ls-tree', base, '--', `:(literal)${f}`], { env })
        const [, mode, sha] = /^(\d+) blob ([0-9a-f]+)\t/.exec(was) ?? []
        if (mode && sha) await ok(this.top, ['update-index', '--add', '--cacheinfo', `${mode},${sha},${f}`], { env })
        else await ok(this.top, ['update-index', '--force-remove', '--', f], { env })
      }
      const tree = await text(this.top, ['write-tree'], { env })
      return { sha: await text(this.top, ['commit-tree', tree, '-p', base, '-m', 'Changed files of a shared chat'], { env }), left: [...new Set(left)] }
    })
  }
  /** Merges two states in memory. Nothing in the project is touched. */
  async merge(a: string, b: string): Promise<{ tree: string; clashes: string[] }> {
    const r = await call(this.top, ['merge-tree', '--write-tree', '--name-only', '-z', '--no-messages', a, b], { env: await this.#own(), ms: 60_000 })
    const [tree = '', ...files] = String(r.out).split('\0').filter(Boolean)
    if (r.code > 1 || !SHA.test(tree)) throw new Error(/usage|unknown|not a git command/i.test(r.err) ? 'The trial merge needs Git 2.38 or newer.' : `The trial merge didn't work: ${bare(r.err).split('\n')[0]!.slice(0, 200)}`)
    return { tree, clashes: r.code === 1 ? [...new Set(files)].slice(0, 100) : [] }
  }
  /** Writes a merged state into an empty folder. Links become plain files, so none can lead out of it. */
  async unpack(tree: string, into: string): Promise<void> {
    await this.#inIndex(async (env) => {
      await ok(this.top, ['read-tree', tree], { env })
      await ok(this.top, ['checkout-index', '-a', '-q', `--prefix=${into.replaceAll('\\', '/')}/`], { env, ms: 120_000 })
    })
  }
  has(sha: string): Promise<boolean> { return this.#own().then((env) => call(this.top, ['cat-file', '-e', `${sha}^{commit}`], { env })).then((r) => r.code === 0) }
}
