import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { signedOut, surroundings } from '../agent/run.ts'
import type { Login } from './api.ts'

export interface Ran { code: number; out: Buffer; err: string }
/** Starts one program with fixed arguments. There is no shell and no line of text put together. */
export function start(program: string, args: string[], o: { cwd?: string; env: NodeJS.ProcessEnv; input?: Buffer | string; signal?: AbortSignal; ms?: number; most?: number }): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd: o.cwd, env: o.env, windowsHide: true, signal: o.signal, stdio: ['pipe', 'pipe', 'pipe'] }), out: Buffer[] = []
    let err = '', size = 0, late = false
    const limit = setTimeout(() => { late = true; child.kill() }, o.ms ?? 60_000)
    child.stdout.on('data', (b: Buffer) => { if ((size += b.length) > (o.most ?? 32e6)) child.kill(); else out.push(b) })
    child.stderr.on('data', (b: Buffer) => { err = (err + String(b)).slice(-16_000) })
    child.on('error', (e) => { clearTimeout(limit); reject(e) })
    child.on('close', (code) => { clearTimeout(limit); if (late) reject(new Error('This took too long, so it was stopped.')); else resolve({ code: code ?? 1, out: Buffer.concat(out), err }) })
    child.stdin.on('error', () => {})
    child.stdin.end(o.input)
  })
}
/** Settings for git by its surroundings, so a key never stands in a list of arguments, which every program can read. */
function withConfig(env: NodeJS.ProcessEnv, list: [string, string][]): NodeJS.ProcessEnv {
  const next = { ...env }, from = Number(env.GIT_CONFIG_COUNT) || 0
  list.forEach(([k, v], i) => { next[`GIT_CONFIG_KEY_${from + i}`] = k; next[`GIT_CONFIG_VALUE_${from + i}`] = v })
  next.GIT_CONFIG_COUNT = String(from + list.length)
  return next
}
/** The address of the other side is always checked, also when a setting for this one place says otherwise. */
const SAFE: [string, string][] = [['http.sslVerify', 'true'], ['http.https://github.com/.sslVerify', 'true']]
/** The surroundings in which git may sign in at GitHub, and only there. Without a login of the app git takes its own, as in the user's terminal, but never opens a window. */
export function signedIn(login: Login, gh: string | null): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...surroundings(), GCM_INTERACTIVE: 'never', SSH_ASKPASS_REQUIRE: 'never', LC_ALL: 'C' }
  if (login.kind === 'key') return withConfig(env, [['credential.helper', ''], ...SAFE, ['http.https://github.com/.extraheader', `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${login.key}`).toString('base64')}`]])
  if (login.kind === 'gh' && gh) return withConfig(env, [...SAFE, ['credential.https://github.com.helper', ''], ['credential.https://github.com.helper', `!'${gh.replaceAll('\\', '/').replaceAll('\'', '\'\\\'\'')}' auth git-credential`]])
  return env
}

/** git in one folder. Everything that can start code of the project, such as the checks before a commit and a push, runs without the sign-in. */
export class Git {
  readonly #program: string
  readonly #at: string
  readonly #signal: AbortSignal | undefined
  constructor(program: string, at: string, signal?: AbortSignal) { this.#program = program; this.#at = at; this.#signal = signal }
  run(args: string[], o: { env?: NodeJS.ProcessEnv; input?: string; ms?: number } = {}): Promise<Ran> {
    return start(this.#program, ['-c', 'core.quotePath=false', '-c', 'core.fsmonitor=false', '-c', 'advice.detachedHead=false', '-c', 'color.ui=false', ...args], { cwd: this.#at, env: o.env ?? { ...signedOut(surroundings()), LC_ALL: 'C' }, input: o.input, ms: o.ms, signal: this.#signal })
  }
  async text(args: string[]): Promise<string | null> { const r = await this.run(args); return r.code ? null : r.out.toString('utf8').trimEnd() }
  async must(args: string[], o: { env?: NodeJS.ProcessEnv; input?: string; ms?: number } = {}): Promise<string> { const r = await this.run(args, o); if (r.code) throw new Error(`Git says: ${plainly(r)}`); return r.out.toString('utf8').trimEnd() }
  async names(args: string[]): Promise<string[]> { return (await this.must(args)).split('\0').filter(Boolean) }

  /** Where a push really goes. git knows it, the file alone doesn't: a setting can lead an address to another place, or to several. */
  async goes(remote: string): Promise<string[]> { return (await this.must(['remote', 'get-url', '--push', '--all', remote])).split('\n').map((l) => l.trim()).filter(Boolean) }
  /** The titles of the commits that aren't online yet, the newest first. Without a name: all, because a new place has none. */
  async earlier(remote?: string): Promise<string[]> { return (await this.text(['log', '--format=%s', 'HEAD', ...(remote ? ['--not', `--remotes=${remote}`] : [])]))?.split('\n').filter(Boolean) ?? [] }
  /** Projects inside this one that no list names. git takes only a pointer to such a folder, never its files. `of`: a commit, else what a commit of everything would take. */
  async inner(of?: string): Promise<string[]> {
    const linked = (await this.names(of ? ['ls-tree', '-r', '-z', of] : ['ls-files', '-s', '-z']).catch(() => [])).filter((l) => l.startsWith('160000 ')).map((l) => l.slice(l.indexOf('\t') + 1))
    const named = new Set((await this.text(['config', '-f', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$']))?.split('\n').map((l) => l.slice(l.indexOf(' ') + 1).trim()) ?? [])
    return linked.filter((p) => !named.has(p))
  }
  /**
   * Sends one commit with the sign-in. It goes from an empty folder that only borrows what the project holds, so nothing of the project counts there: no
   * hook, no helper for passwords, no proxy, no other address. `there`: what the branch is at online afterwards.
   */
  async send(url: string, sha: string, branch: string, env: NodeJS.ProcessEnv): Promise<Ran & { there: string | null }> {
    const folder = mkdtempSync(path.join(tmpdir(), 'app-git-')), bare = path.join(folder, 'git'), hooks = path.join(folder, 'hooks'), own = async (what: string): Promise<string> => path.resolve(this.#at, await this.must(['rev-parse', '--git-path', what]))
    try {
      mkdirSync(hooks)
      const form = await this.text(['rev-parse', '--show-object-format']), clean = new Git(this.#program, folder, this.#signal), git = (args: string[]): string[] => ['-c', `core.hooksPath=${hooks}`, `--git-dir=${bare}`, ...args]
      await clean.must(['init', '-q', '--bare', '--template=', ...(form && form !== 'sha1' ? [`--object-format=${form}`] : []), bare])
      mkdirSync(path.join(bare, 'objects', 'info'), { recursive: true })
      writeFileSync(path.join(bare, 'objects', 'info', 'alternates'), `${(await own('objects')).replaceAll('\\', '/')}\n`)
      const shallow = await own('shallow')
      if (existsSync(shallow)) copyFileSync(shallow, path.join(bare, 'shallow'))
      await clean.must(git(['remote', 'add', 'to', url]))
      for (const way of [['--push', '--all'], ['--all']]) if (await clean.must(git(['remote', 'get-url', ...way, 'to'])) !== url) throw new Error('It was not sent: a setting of git on this computer leads this address on to another one. Tell the user.')
      const r = await clean.run(git(['push', '--no-verify', 'to', `${sha}:refs/heads/${branch}`]), { env, ms: 600_000 })
      return { ...r, there: r.code ? null : (await clean.must(git(['ls-remote', 'to', `refs/heads/${branch}`]), { env })).split('\t')[0] || null }
    } finally { rmSync(folder, { recursive: true, force: true }) }
  }
  /** Brings a repository here. It begins in an empty folder without hooks, so no other project has a say in it. */
  async clone(args: string[], env: NodeJS.ProcessEnv): Promise<Ran> {
    const folder = mkdtempSync(path.join(tmpdir(), 'app-git-'))
    try { return await new Git(this.#program, folder, this.#signal).run(['-c', 'core.symlinks=false', '-c', `core.hooksPath=${folder}`, 'clone', '-q', '--template=', '--no-recurse-submodules', ...args], { env, ms: 900_000 }) } finally { rmSync(folder, { recursive: true, force: true }) }
  }

  /** The files a commit of everything would take, also where there is no git yet. */
  async all(): Promise<string[]> {
    if (await this.text(['rev-parse', '--git-dir']) !== null) return this.names(['ls-files', '-z', '-co', '--exclude-standard', '--deduplicate'])
    const at = mkdtempSync(path.join(tmpdir(), 'app-git-'))
    try {
      await this.must(['init', '-q', '--bare', at])
      return await this.names([`--git-dir=${at}`, '--work-tree=.', 'ls-files', '-z', '-o', '--exclude-standard'])
    } finally { rmSync(at, { recursive: true, force: true }) }
  }
  /** The project's own checks before a push. null: fine, or there are none. False: this git can't run them alone. */
  async checks(remote: string, url: string, branch: string, sha: string): Promise<string | null | false> {
    const folder = mkdtempSync(path.join(tmpdir(), 'app-git-')), file = path.join(folder, 'refs')
    try {
      writeFileSync(file, `refs/heads/${branch} ${sha} refs/heads/${branch} ${'0'.repeat(sha.length)}\n`)
      const r = await this.run(['hook', 'run', '--ignore-missing', `--to-stdin=${file}`, 'pre-push', '--', remote, url], { ms: 600_000 })
      if (r.code === 129 || /is not a git command|unknown option/i.test(r.err)) return false
      return r.code ? `${r.out.toString('utf8')}\n${r.err}`.trim().slice(-3_000) || 'They gave no reason.' : null
    } finally { rmSync(folder, { recursive: true, force: true }) }
  }
}
/** What git said, without the lines that only help in a terminal. */
export function plainly(r: Ran): string {
  const lines = `${r.err}\n${r.code ? r.out.toString('utf8') : ''}`.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1').split('\n').map((l) => l.trim()).filter((l) => l && !/^hint:/i.test(l))
  return lines.slice(-12).join('\n').slice(0, 1_500) || 'nothing'
}
