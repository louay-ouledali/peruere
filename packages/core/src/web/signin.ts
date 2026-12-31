import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { BRAND } from '@app/shared'
import { wait } from '../util/wait.ts'
import type { Fetch, Reply } from './gate.ts'
import { USER_AGENT } from './net.ts'

/** How a search service lets the user in through the browser. All addresses are fixed here, as read in their documents on 28 December 2026: an answer can't send a code or a key anywhere else. */
export interface SignIn {
  /** `code`: the page shows a code and the app asks until the user said yes. `browser`: the page sends the browser back to the app. */
  how: 'code' | 'browser'
  /** Where a code is asked for, or the page where the user says yes. */
  begin: string
  token: string
  /** The app gets a name of its own there first. Without it any short name does. */
  register?: string
  revoke?: string
  /** The site of the page with the code. */
  site: string
  scope?: string
  resource?: string
  /** Named in the answer of the browser, when the service does that. */
  issuer?: string
  /** Where questions go after signing in, when it isn't the address for a key. */
  asks?: string
  /** Some only send the browser back to `localhost`, with any port. The door still listens on 127.0.0.1 alone. */
  back?: 'localhost'
  /** What the user made at the service for themselves, instead of a name of the app's own. */
  client?: string
  secret?: string
  /** What this service wants to hear besides. */
  more?: Record<string, string>
}
/** What signing in brought. It is kept locked like any other key. */
export interface Signed { access: string; refresh?: string; /** From then on it has to be renewed. */ until?: number; client?: string }
/** The user has to sign in again. */
export class Ended extends Error {}

const DEVICE = 'urn:ietf:params:oauth:grant-type:device_code', LONG = 10 * 60_000
const PLAIN = /^[\x21-\x7e]{1,8000}$/
const b64 = (b: Buffer): string => b.toString('base64url')
const same = (a: string, b: string): boolean => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }
type Answer = Record<string, unknown>
const word = (v: unknown): string | undefined => (typeof v === 'string' && PLAIN.test(v) ? v : undefined)
const read = (r: Reply): Answer => { try { const j: unknown = JSON.parse(r.text); return j && typeof j === 'object' && !Array.isArray(j) ? j as Answer : {} } catch { return {} } }

async function post(fetch: Fetch, url: string, body: Record<string, unknown>, signal: AbortSignal, form = true): Promise<{ status: number; said: Answer }> {
  const data = form ? Buffer.from(new URLSearchParams(body as Record<string, string>).toString()) : body
  const r = await fetch(url, { method: 'POST', headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: data, signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) })
  return { status: r.status, said: read(r) }
}
function signedOf(said: Answer, client: string | undefined, before?: Signed): Signed | null {
  const access = word(said['access_token']) ?? word(said['api_key']), refresh = word(said['refresh_token']) ?? before?.refresh, lasts = Number(said['expires_in'])
  if (!access || (said['token_type'] !== undefined && !/^bearer$/i.test(String(said['token_type'])))) return null
  return { access, ...(refresh ? { refresh } : {}), ...(lasts > 0 ? { until: Date.now() + lasts * 1_000 } : {}), ...(client ? { client } : {}) }
}

/** What the user sees while the app waits for them. */
export interface Asked { address: string; code?: string; until: number }
interface SignInOptions { fetch: Fetch; name: string; signal: AbortSignal; show: (a: Asked) => void; /** For the tests: shortens the waiting. */ second?: number }

/** Runs until the user said yes or no, or the time is over. */
export async function signIn(w: SignIn, o: SignInOptions): Promise<Signed> { return w.how === 'code' ? byCode(w, o) : byBrowser(w, o) }

async function register(w: SignIn, o: SignInOptions, back?: string): Promise<string> {
  if (w.client) return w.client
  if (!w.register) return BRAND.id
  const { status, said } = await post(o.fetch, w.register, { client_name: BRAND.name, ...(back ? { redirect_uris: [back], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', ...(w.scope ? { scope: w.scope } : {}) } : {}) }, o.signal, false), id = word(said['client_id'])
  if ((status !== 200 && status !== 201) || !id) throw new Error(`${o.name} didn't let the app begin (${status}). Try it again later, or enter a key.`)
  return id
}

async function byCode(w: SignIn, o: SignInOptions): Promise<Signed> {
  const client = await register(w, o), more = { ...(w.scope ? { scope: w.scope } : {}), ...(w.resource ? { resource: w.resource } : {}) }
  const { status, said } = await post(o.fetch, w.begin, { client_id: client, ...more }, o.signal), device = word(said['device_code']), code = word(said['user_code'])
  const page = [said['verification_uri_complete'], said['verification_uri']].map((x) => { try { const u = new URL(String(x)); return u.protocol === 'https:' && u.host === w.site && !u.username ? u.href : null } catch { return null } }).find((x) => !!x)
  if (status !== 200 || !device || !code || !/^[A-Z0-9-]{4,20}$/i.test(code) || !page) throw new Error(`${o.name} gave no code. Try it again later, or enter a key.`)
  const until = Date.now() + Math.min(LONG * 3, Math.max(30, Number(said['expires_in']) || 600) * 1_000)
  let gap = Math.min(60, Math.max(1, Number(said['interval']) || 5))
  o.show({ address: page, code, until })
  for (;;) {
    await wait(gap * (o.second ?? 1_000), o.signal)
    if (Date.now() > until) throw new Error('The code is too old. Start again.')
    let a
    // One lost answer is no reason to begin again.
    try { a = await post(o.fetch, w.token, { grant_type: DEVICE, client_id: client, device_code: device }, o.signal) } catch { o.signal.throwIfAborted(); continue }
    if (a.status === 200) { const got = signedOf(a.said, w.register ? client : undefined); if (got) return got }
    const why = a.said['error']
    if (why === 'slow_down') gap = Math.min(60, Math.max(gap + 5, Number(a.said['interval']) || 0))
    else if (a.status === 429 || a.status >= 500) gap = Math.min(60, gap + 5)
    else if (why !== 'authorization_pending') throw new Error(why === 'access_denied' ? `You said no at ${o.name}.` : why === 'expired_token' ? 'The code is too old. Start again.' : `${o.name} didn't accept the code. Start again.`)
  }
}

const page = (text: string): string => `<!doctype html><meta charset="utf-8"><title>${BRAND.name}</title><body style="background:#000;color:#fff;font:16px system-ui;display:grid;place-items:center;height:90vh"><p>${text}</p>`
const HEAD = { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close' }

/** A small door on this computer, open for this one sign-in. Whatever doesn't bring the number that only this sign-in knows is turned away, and the door keeps waiting. */
async function byBrowser(w: SignIn, o: SignInOptions): Promise<Signed> {
  const state = b64(randomBytes(32)), proof = b64(randomBytes(48)), until = Date.now() + LONG, host = w.back ?? '127.0.0.1'
  let server: Server | null = null
  try {
    let done!: (code: string) => void, fail!: (e: Error) => void
    const came = new Promise<string>((ok, no) => { done = ok; fail = no })
    came.catch(() => {})
    const door = server = createServer((req, res) => {
      const { port } = door.address() as AddressInfo, no = (): void => { res.writeHead(400, HEAD).end(page('This is not the page that was expected. Go back to the app.')) }
      if (req.method !== 'GET' || req.headers.host !== `${host}:${port}`) return no()
      let u: URL
      try { u = new URL(req.url ?? '', `http://${host}:${port}`) } catch { return no() }
      const q = u.searchParams, from = q.get('iss')
      if (u.pathname !== '/signed-in' || !same(q.get('state') ?? '', state) || (from !== null && w.issuer && from.replace(/\/$/, '') !== w.issuer)) return no()
      const code = word(q.get('code'))
      if (!code && !q.get('error')) return no()
      res.writeHead(200, HEAD).end(page(code ? 'You can close this page and go back to the app.' : 'Nothing was connected. You can close this page.'))
      if (code) done(code); else fail(new Error(q.get('error') === 'access_denied' ? `You said no at ${o.name}.` : `${o.name} didn't let you in. Start again.`))
    })
    await new Promise<void>((ok, no) => { door.once('error', no); door.listen(0, '127.0.0.1', ok) })
    const back = `http://${host}:${(door.address() as AddressInfo).port}/signed-in`, client = await register(w, o, back)
    const more = { ...(w.scope ? { scope: w.scope } : {}), ...(w.resource ? { resource: w.resource } : {}) }
    o.show({ address: `${w.begin}?${new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: back, state, code_challenge: b64(createHash('sha256').update(proof).digest()), code_challenge_method: 'S256', ...more, ...w.more })}`, until })
    const code = await Promise.race([came, wait(until - Date.now(), o.signal).then(() => { throw new Error('That took too long. Start again.') })])
    const { status, said } = await post(o.fetch, w.token, { grant_type: 'authorization_code', code, client_id: client, redirect_uri: back, code_verifier: proof, ...(w.secret ? { client_secret: w.secret } : {}), ...(w.resource ? { resource: w.resource } : {}) }, o.signal), got = status === 200 ? signedOf(said, client) : null
    if (!got) throw new Error(`${o.name} gave no key (${status}). Start again.`)
    return got
  } finally { server?.close(); server?.closeIdleConnections() }
}

/** A new key for the old one. `Ended`: the service wants to see the user again. Any other error is only trouble on the way. */
export async function renew(w: SignIn, old: Signed, fetch: Fetch, signal: AbortSignal): Promise<Signed> {
  if (!old.refresh) throw new Ended('It has ended.')
  const { status, said } = await post(fetch, w.token, { grant_type: 'refresh_token', refresh_token: old.refresh, ...(old.client ? { client_id: old.client } : {}), ...(w.secret ? { client_secret: w.secret } : {}), ...(w.resource ? { resource: w.resource } : {}) }, signal)
  if (status === 200) { const got = signedOf(said, old.client, old); if (got) return got }
  if (status === 400 || status === 401) throw new Ended('It has ended.')
  throw new Error(`No new key came (${status}).`)
}
/** Tells the service that the app is gone. Nobody waits for it. */
export async function giveBack(w: SignIn, old: Signed, fetch: Fetch): Promise<void> {
  if (w.revoke) await post(fetch, w.revoke, { token: old.refresh ?? old.access, ...(old.client ? { client_id: old.client } : {}) }, AbortSignal.timeout(10_000)).catch(() => {})
}
