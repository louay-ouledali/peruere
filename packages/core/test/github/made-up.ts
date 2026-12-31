import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Safe } from '../../src/connector/keys.ts'
import type { Fetch, Got, Send } from '../../src/github/api.ts'
import { Hub } from '../../src/github/hub.ts'
import { Logins, type LoginOptions } from '../../src/github/login.ts'
import { gitProgram } from '../../src/team/git.ts'

export const KEY = `ghp_${'x'.repeat(36)}`
export const reply = (body: unknown, status = 200, headers: Record<string, string> = {}): Got => ({ status, header: (n) => headers[n.toLowerCase()] ?? null, data: Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) })
export type Route = (at: URL, o: Send) => Got | undefined
export const repo = (name: string, more: object = {}): object => ({ full_name: name, name: name.split('/')[1], description: 'A small tool', language: 'TypeScript', stargazers_count: 1234, forks_count: 2, open_issues_count: 1, pushed_at: '2026-12-01T10:00:00Z', license: { spdx_id: 'MIT' }, default_branch: 'main', topics: [], homepage: null, archived: false, fork: false, private: false, html_url: `https://github.com/${name}`, size: 10, ...more })
/** A made-up GitHub. Nothing here reaches the network, and what isn't answered is an error. */
export function madeUp(routes: Route, o: Partial<LoginOptions> = {}): { hub: Hub; logins: Logins; asked: { method: string; url: string; headers: Record<string, string>; body: unknown }[]; clock: { now: number }; kept: { value: unknown } } {
  const asked: { method: string; url: string; headers: Record<string, string>; body: unknown }[] = [], clock = { now: Date.parse('2026-12-27T12:00:00Z') }, kept: { value: unknown } = { value: null }
  const fetch: Fetch = async (url, s) => { asked.push({ method: s.method, url, headers: s.headers, body: s.body }); return routes(new URL(url), s) ?? reply({ message: 'Not Found' }, 404) }
  const safe: Safe = { byWindows: false, hide: (k) => `hidden:${Buffer.from(k).toString('base64')}`, show: (h) => Buffer.from(h.slice(7), 'base64').toString() }
  const logins: Logins = new Logins({ read: () => kept.value, write: (k) => { kept.value = k }, safe: async () => safe, gh: () => null, fetch, second: 1, onChange: () => hub.api.forget(), ...o })
  const hub: Hub = new Hub({ logins, git: gitProgram, gh: () => null, fetch, now: () => clock.now, stand: /^url\.(.+)\.insteadOf$/.exec(process.env.GIT_CONFIG_KEY_0 ?? '')?.[1] })
  return { hub, logins, asked, clock, kept }
}
/** Folders where every address at github.com leads into this computer. git itself is real. */
export function ground(): { at: string; online: string; project(name: string, files: Record<string, string>): string; git(folder: string, ...args: string[]): string; end(): void } {
  const at = mkdtempSync(path.join(tmpdir(), 'hub-')), online = path.join(at, 'online'), old = { ...process.env }
  mkdirSync(online)
  const set: Record<string, string> = { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(at, 'none'), GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${online.replaceAll('\\', '/')}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/' }
  writeFileSync(path.join(at, 'none'), '')
  Object.assign(process.env, set)
  const git = (folder: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', ...args], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  return {
    at, online, git,
    project: (name, files) => { const p = path.join(at, name); for (const [f, t] of Object.entries(files)) { mkdirSync(path.dirname(path.join(p, f)), { recursive: true }); writeFileSync(path.join(p, f), t) } return p },
    end: () => { for (const k of Object.keys(set)) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; rmSync(at, { recursive: true, force: true }) },
  }
}
