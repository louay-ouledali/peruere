import { http } from '../util/http.ts'
import { Refused, USER_AGENT } from '../web/net.ts'

/** The page where the user signs in, as the window names it. */
export const WHERE = 'Settings, Permissions, Your accounts'
export interface Got { status: number; header(name: string): string | null; data: Buffer }
export interface Send { method: Method; headers: Record<string, string>; body?: unknown; signal?: AbortSignal; most: number }
export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type Fetch = (url: string, o: Send) => Promise<Got>
/** `gh` with fixed arguments. The key stays with it. */
export type Gh = (args: string[], o: { input?: Buffer; signal?: AbortSignal; most?: number }) => Promise<{ code: number; out: Buffer; err: string }>
export type Login = { kind: 'none' } | { kind: 'gh'; run: Gh } | { kind: 'key'; key: string }
/** Something needs a login that isn't there. */
export class NoLogin extends Refused {}

export const straight: Fetch = async (url, o) => {
  const r = await http(url, { method: o.method, headers: o.headers, body: o.body, signal: o.signal }), parts: Buffer[] = []
  let size = 0
  for await (const b of r.body) { if ((size += b.length) > o.most) throw new Refused('This is too large.'); parts.push(Buffer.from(b)) }
  return { status: r.status, header: r.header, data: Buffer.concat(parts) }
}
const API = 'https://api.github.com', RAW = 'https://raw.githubusercontent.com', UPLOADS = 'https://uploads.github.com'
const HOUR = 3_600_000, MOST = 8 * 2 ** 20, KEPT = 300, KEPT_BYTES = 30e6
interface Kept { at: number; tag: string | null; data: Buffer }
export interface Limit { until: number; what: string }

/**
 * The interface of GitHub. Reading works without a login, sixty times an hour, so an answer counts for an hour and is asked for again only with its mark.
 * Answers stay in memory, because some come from private repositories. A key goes to api.github.com and uploads.github.com and nowhere else.
 */
export class Api {
  #fetch: Fetch
  #login: () => Promise<Login>
  #now: () => number
  #kept = new Map<string, Kept>()
  #bytes = 0
  #limits = new Map<string, number>()
  constructor(o: { fetch?: Fetch; login: () => Promise<Login>; now?: () => number }) { this.#fetch = o.fetch ?? straight; this.#login = o.login; this.#now = o.now ?? Date.now }
  /** After a change nothing old is told, and after a new login neither. */
  forget(): void { this.#kept.clear(); this.#bytes = 0; this.#limits.clear() }
  async signedIn(): Promise<boolean> { return (await this.#login()).kind !== 'none' }

  async json<T>(path: string, o: { signal?: AbortSignal; fresh?: boolean } = {}): Promise<T> { return JSON.parse((await this.get(path, o)).toString('utf8')) as T }
  /** null when it isn't there. */
  async maybe<T>(path: string, o: { signal?: AbortSignal; fresh?: boolean } = {}): Promise<T | null> { try { return await this.json<T>(path, o) } catch (e) { if (e instanceof Missing) return null; throw e } }
  async get(path: string, o: { signal?: AbortSignal; fresh?: boolean; accept?: string; most?: number } = {}): Promise<Buffer> {
    const login = await this.#login(), key = `${login.kind} ${o.accept ?? ''} ${path}`, old = this.#kept.get(key)
    if (old && !o.fresh && this.#now() - old.at < HOUR) return old.data
    const r = await this.#ask(login, 'GET', path, { ...o, headers: old?.tag ? { 'if-none-match': old.tag } : {} })
    if (r.status === 304 && old) { old.at = this.#now(); return old.data }
    this.#keep(key, { at: this.#now(), tag: r.header('etag'), data: r.data })
    return r.data
  }
  async send<T>(method: Exclude<Method, 'GET'>, path: string, body: unknown, o: { signal?: AbortSignal } = {}): Promise<T | null> {
    const login = await this.#login()
    if (login.kind === 'none') throw new NoLogin('This needs a login at GitHub.')
    try { const r = await this.#ask(login, method, path, { ...o, body }); return r.data.length ? JSON.parse(r.data.toString('utf8')) as T : null } finally { this.#kept.clear(); this.#bytes = 0 }
  }
  /** A file as it is, without a question to the interface. null: not there, or not public. */
  async raw(owner: string, name: string, ref: string, path: string, signal?: AbortSignal): Promise<Buffer | null> {
    const url = `${RAW}/${[owner, name, ref, ...path.split('/')].map(encodeURIComponent).join('/')}`, old = this.#kept.get(url)
    if (old && this.#now() - old.at < HOUR) return old.data
    const r = await this.#out(url, { method: 'GET', headers: { 'user-agent': USER_AGENT, ...(old?.tag ? { 'if-none-match': old.tag } : {}) }, signal, most: MOST })
    if (r.status === 304 && old) { old.at = this.#now(); return old.data }
    if (r.status !== 200) return null
    this.#keep(url, { at: this.#now(), tag: r.header('etag'), data: r.data })
    return r.data
  }
  #keep(key: string, k: Kept): void {
    this.#bytes += k.data.length - (this.#kept.get(key)?.data.length ?? 0)
    this.#kept.delete(key)
    this.#kept.set(key, k)
    for (const [old, x] of this.#kept) { if (this.#kept.size <= KEPT && this.#bytes <= KEPT_BYTES) break; this.#kept.delete(old); this.#bytes -= x.data.length }
  }
  async #out(url: string, o: Send): Promise<Got> {
    const limit = AbortSignal.timeout(o.method === 'GET' ? 20_000 : 120_000)
    try { return await this.#fetch(url, { ...o, signal: o.signal ? AbortSignal.any([o.signal, limit]) : limit }) } catch (e) {
      o.signal?.throwIfAborted()
      if (e instanceof Refused) throw e
      throw new Refused(limit.aborted ? 'GitHub took too long to answer.' : 'GitHub could not be reached.', { cause: e })
    }
  }
  async #ask(login: Login, method: Method, path: string, o: { signal?: AbortSignal; accept?: string; most?: number; body?: unknown; headers?: Record<string, string> }): Promise<Got> {
    const kind = `${login.kind} ${path.startsWith('/search/code') ? 'code' : path.startsWith('/search/') ? 'search' : 'core'}`, until = this.#limits.get(kind) ?? 0
    if (until > this.#now()) throw this.#full(login, until)
    const headers = { accept: o.accept ?? 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...o.headers }, most = o.most ?? MOST
    let r: Got, at = path.startsWith('https://') ? path : API + path
    if (!at.startsWith(`${API}/`) && !at.startsWith(`${UPLOADS}/`)) throw new Refused('This address is not at GitHub.')
    if (login.kind === 'gh') r = await viaGh(login.run, method, at, headers, { body: o.body, signal: o.signal, most })
    else for (let hop = 0; ; hop++) {
      const own = at.startsWith(`${API}/`) || at.startsWith(`${UPLOADS}/`)
      r = await this.#out(at, { method, headers: { 'user-agent': USER_AGENT, ...headers, ...(login.kind === 'key' && own ? { authorization: `Bearer ${login.key}` } : {}) }, body: o.body, signal: o.signal, most })
      const next = r.status >= 301 && r.status <= 308 && r.status !== 304 && method === 'GET' ? r.header('location') : null
      if (!next) break
      const to = new URL(next, at)
      // A renamed repository, or the place where archives lie.
      if (hop >= 3 || to.protocol !== 'https:' || to.port || !['api.github.com', 'codeload.github.com'].includes(to.hostname)) throw new Refused('GitHub sent the app to another place, so it stopped.')
      at = to.href
    }
    const left = r.header('x-ratelimit-remaining'), wait = Number(r.header('retry-after')), reset = Number(r.header('x-ratelimit-reset')) * 1_000
    if ((r.status === 403 || r.status === 429) && (left === '0' || wait > 0 || r.status === 429)) {
      const end = wait > 0 ? this.#now() + wait * 1_000 : reset > this.#now() ? reset : this.#now() + 60_000
      this.#limits.set(kind, end)
      throw this.#full(login, end)
    }
    if (left === '0' && reset > this.#now()) this.#limits.set(kind, reset)
    if (r.status === 304 || (r.status >= 200 && r.status < 300)) return r
    throw refusal(r, login)
  }
  #full(login: Login, until: number): Refused {
    const at = new Date(until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    return new Refused(`GitHub answers no more questions until ${at}.${login.kind === 'none' ? ` Without a login it allows 60 an hour. Tell the user that a login at GitHub, under ${WHERE}, lifts this.` : ''}`)
  }
}
export class Missing extends Refused {}
function refusal(r: Got, login: Login): Refused {
  let said = ''
  try { const j = JSON.parse(r.data.toString('utf8')) as { message?: string; errors?: (string | { message?: string; field?: string; code?: string })[] }; said = [j.message, ...(j.errors ?? []).map((e) => (typeof e === 'string' ? e : e.message ?? [e.field, e.code].filter(Boolean).join(' ')))].filter(Boolean).join('. ').slice(0, 300) } catch { /* no words */ }
  if (r.status === 404) return new Missing(`GitHub doesn't have this${login.kind === 'none' ? ', or it is private. Private things need a login' : ', or this login may not see it'}.`)
  if (r.status === 401) return login.kind === 'none' ? new NoLogin('This needs a login at GitHub.') : new Refused(`GitHub does not accept the login any more. Tell the user to sign in again, under ${WHERE}.`)
  if (r.status === 403) return new Refused(`This login has no right to do that.${said ? ` GitHub says: ${said}` : ''}`)
  return new Refused(`GitHub said no (${r.status})${said ? `: ${said}` : ''}`)
}
/** `gh api` prints the answer with its head. It ends with an error for a status such as 404, but the answer is there all the same. */
async function viaGh(run: Gh, method: Method, at: string, headers: Record<string, string>, o: { body?: unknown; signal?: AbortSignal; most: number }): Promise<Got> {
  const input = o.body === undefined ? undefined : Buffer.isBuffer(o.body) ? o.body : Buffer.from(JSON.stringify(o.body))
  if (Buffer.isBuffer(o.body)) headers = { ...headers, 'content-type': 'application/octet-stream' }
  const r = await run(['api', '--include', '--hostname', 'github.com', '--method', method, ...Object.entries(headers).flatMap(([k, v]) => ['--header', `${k}: ${v}`]), ...(input ? ['--input', '-'] : []), at.startsWith(`${API}/`) ? at.slice(API.length + 1) : at], { input, signal: o.signal, most: o.most })
  o.signal?.throwIfAborted()
  const end = /\r?\n\r?\n/.exec(r.out.subarray(0, 64_000).toString('latin1')), head = end ? r.out.subarray(0, end.index).toString('latin1') : '', status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(head)?.[1])
  if (!status) throw /auth login|not logged|authentication/i.test(r.err) ? new NoLogin('gh is not signed in at GitHub any more.') : new Refused('gh could not reach GitHub.')
  const lines = new Map(head.split(/\r?\n/).slice(1).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()] as const }))
  return { status, header: (n) => lines.get(n.toLowerCase()) ?? null, data: r.out.subarray(end!.index + end![0].length) }
}
