import type { GitHubLogin } from '@app/shared'
import type { Safe } from '../connector/keys.ts'
import { USER_AGENT } from '../web/net.ts'
import { straight, type Fetch, type Gh, type Login } from './api.ts'

/** The app has to be registered once at GitHub, by its owner. Until then the way with a code isn't offered. This number is no secret. */
const CLIENT_ID = ''
const SITE = 'https://github.com'
interface Kept { way: 'none' | 'gh' | 'key'; key?: string; name?: string }
export interface LoginOptions {
  read: () => unknown
  write: (k: Kept) => void
  safe: () => Promise<Safe>
  /** `gh`, when it is on this computer and signed in. */
  gh: () => Gh | null
  fetch?: Fetch
  client?: string
  onChange?: () => void
  /** For the tests: shortens the waiting. */
  second?: number
}
/** Who the app is at GitHub. Nothing public needs it. The user picks one of three ways, and none is used before they said so. */
export class Logins {
  #o: LoginOptions
  #k: Kept
  #fetch: Fetch
  #code: { user: string; address: string; until: number } | null = null
  #stop: AbortController | null = null
  #why = ''
  constructor(o: LoginOptions) { this.#o = o; const k = o.read() as Kept | null; this.#k = k?.way ? k : { way: 'none' }; this.#fetch = o.fetch ?? straight }
  #save(k: Kept): void { this.#k = k; this.#o.write(k); this.#o.onChange?.() }

  async now(): Promise<Login> {
    if (this.#k.way === 'gh') { const run = this.#o.gh(); return run ? { kind: 'gh', run } : { kind: 'none' } }
    if (this.#k.way === 'key' && this.#k.key) return { kind: 'key', key: (await this.#o.safe()).show(this.#k.key) }
    return { kind: 'none' }
  }
  /** `gh` could be used, but the user hasn't said so. */
  get offers(): boolean { return this.#k.way === 'none' && !!this.#o.gh() }
  view(): GitHubLogin {
    const gh = !!this.#o.gh()
    return { way: this.#k.way, ...(this.#k.name ? { name: this.#k.name } : {}), gh, codes: !!(this.#o.client ?? CLIENT_ID), ...(this.#k.way === 'gh' && !gh ? { gone: true as const } : {}), ...(this.#code ? { code: this.#code } : {}), ...(this.#why ? { why: this.#why } : {}) }
  }
  /** One yes, on a card or in the settings. */
  useGh(): void { this.cancel(); if (!this.#o.gh()) throw new Error('gh is not signed in on this computer.'); this.#why = ''; this.#save({ way: 'gh' }) }
  leave(): void { this.cancel(); this.#why = ''; this.#save({ way: 'none' }) }
  async useKey(key: string): Promise<void> {
    this.cancel()
    const k = key.trim()
    if (!/^(gh[pousr]_|github_pat_)\w{20,}$/.test(k)) throw new Error('This is not a key of GitHub. It begins with ghp_ or github_pat_.')
    const name = await this.#nameOf(k)
    this.#why = ''
    this.#save({ way: 'key', key: (await this.#o.safe()).hide(k), name })
  }
  async #nameOf(key: string): Promise<string> {
    const r = await this.#fetch('https://api.github.com/user', { method: 'GET', headers: { 'user-agent': USER_AGENT, accept: 'application/vnd.github+json', authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000), most: 1e6 }).catch(() => null)
    if (!r) throw new Error('GitHub could not be reached.')
    if (r.status !== 200) throw new Error(r.status === 401 ? 'GitHub does not accept this key.' : `GitHub answered with an error (${r.status}).`)
    return String((JSON.parse(r.data.toString('utf8')) as { login?: unknown }).login ?? '')
  }
  /** A code to type in at github.com. `publish`: only then does the app ask for the right to write. */
  async begin(publish: boolean): Promise<void> {
    const client = this.#o.client ?? CLIENT_ID
    if (!client) throw new Error('This way isn\'t ready yet. Use gh or a key.')
    this.cancel()
    const stop = this.#stop = new AbortController(), post = async (path: string, body: Record<string, string>): Promise<Record<string, string | number | undefined>> => {
      const r = await this.#fetch(SITE + path, { method: 'POST', headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, body: { client_id: client, ...body }, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20_000)]), most: 1e5 })
      if (r.status !== 200) throw new Error(`GitHub answered with an error (${r.status}).`)
      return JSON.parse(r.data.toString('utf8')) as Record<string, string>
    }
    const d = await post('/login/device/code', publish ? { scope: 'repo' } : {}), device = String(d.device_code ?? ''), user = String(d.user_code ?? '')
    if (!device || !/^[A-Z0-9-]{4,20}$/i.test(user)) throw new Error('GitHub gave no code.')
    const until = Date.now() + Number(d.expires_in ?? 900) * 1_000
    // The address is fixed: an answer can't send the user to another page.
    this.#code = { user, address: `${SITE}/login/device`, until }
    this.#why = ''
    this.#o.onChange?.()
    void this.#wait(post, device, Number(d.interval ?? 5), until, stop).catch((e: unknown) => { if (!stop.signal.aborted) this.#end(e instanceof Error ? e.message : 'It didn\'t work.') })
  }
  async #wait(post: (path: string, body: Record<string, string>) => Promise<Record<string, string | number | undefined>>, device: string, gap: number, until: number, stop: AbortController): Promise<void> {
    for (;;) {
      await new Promise((r) => { const t = setTimeout(r, gap * (this.#o.second ?? 1_000)); stop.signal.addEventListener('abort', () => { clearTimeout(t); r(null) }, { once: true }) })
      if (stop.signal.aborted) return
      if (Date.now() > until) return this.#end('The code is too old. Start again.')
      let a
      // One lost answer is no reason to begin again.
      try { a = await post('/login/oauth/access_token', { device_code: device, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }) } catch { continue }
      if (a.access_token) {
        const key = String(a.access_token), name = await this.#nameOf(key), hidden = (await this.#o.safe()).hide(key)
        if (stop.signal.aborted) return
        this.#code = null
        return this.#save({ way: 'key', key: hidden, name })
      }
      if (a.error === 'slow_down') gap = Number(a.interval ?? gap + 5)
      else if (a.error !== 'authorization_pending') return this.#end(a.error === 'access_denied' ? 'You said no at GitHub.' : a.error === 'expired_token' ? 'The code is too old. Start again.' : 'GitHub didn\'t accept the code.')
    }
  }
  #end(why: string): void { this.#code = null; this.#why = why; this.#o.onChange?.() }
  cancel(): void { this.#stop?.abort(); this.#stop = null; if (this.#code) { this.#code = null; this.#o.onChange?.() } }
}
