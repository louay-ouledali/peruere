import { createHash } from 'node:crypto'
import { ANSWER_TOKENS, THINK_TOKENS, type Balance, type Connection, type ConnectionKind, type Effort, type Price } from '@app/shared'
import type { Call, Extras, Turn } from '../engine/engine.ts'
import type { Runnable } from '../tuning/place.ts'
import { http, type Reply } from '../util/http.ts'
import { certificateError, renewedCertificate } from './company.ts'
import { restOf, roomsOf, type Rest, type Rooms } from './limits.ts'
import type { Usage } from './prices.ts'

/** Where to send a request, and with which key. */
export interface Access { kind: ConnectionKind; name: string; address: string; key: string | null; pin?: { cert: string; keep: (cert: string) => void }; here: boolean; /** Another one can take over, so there is no waiting for a busy one. */ hurry?: boolean; /** Gets what the provider says about its limits next to an answer. */ rooms?: (r: Rooms) => void }
/** What a provider tells about a model. */
export interface Found {
  name: string
  label: string
  contextMax: number | null
  /** The provider's own word for each effort it has. null: say nothing about thinking. */
  levels: Partial<Record<Effort, Level>>
  tools: boolean
  /** It can look at pictures. */
  pictures?: boolean
  price: Price | null
  outputMax: number | null
  /** Runs at Ollama although it is reached through the local program. */
  cloud?: boolean
  bytes?: number
  /** A reported parameter count, in billions. */
  paramsB?: number
  /** Size facts of a model on this computer, so the app can work out what fits. */
  shape?: Runnable
  /** More must be asked before it can be used. */
  bare?: boolean
}
export type Level = string | boolean | null
export interface Ask { model: Found; turns: Turn[]; effort: Effort; extras: Extras; window: number; /** The most it may write, thinking included. */ limit: number; keep: Keep; sessionId: string; idleMinutes: number }
export interface Said { text: string; thinking: string; calls: Call[]; cut: boolean; usage: Usage | null; usd: number | null; /** Seconds the provider spent reading and writing, when it says so. */ reading?: number; writing?: number }
/** `again`: what was said so far no longer counts, it begins from the start. */
export type OnDelta = (d: { text?: string; thinking?: string; again?: true; before?: number; /** It has begun to write a call, so it is done thinking. Stays inside the connector. */ acting?: true }) => void

/** One way of talking to a provider. */
export interface Wire {
  models(at: Access): Promise<Found[]>
  /** Fills in what the list left out. */
  describe?(at: Access, model: Found): Promise<Found>
  chat(at: Access, ask: Ask, on: OnDelta, signal: AbortSignal): Promise<Said>
  balance?(at: Access): Promise<Balance | null>
  version?(at: Access): Promise<string | null>
  loaded?(at: Access): Promise<NonNullable<Connection['loaded']>>
}

/** A refusal of the provider, already in words for the user. */
/** The user's own limit stopped it, so nothing was sent. */
type OwnLimit = 'session' | 'month'
export class Refused extends Error { override name = 'Refused'; status: number; limit?: OwnLimit; /** Nobody was reached, so not a word went out. */ unsent?: true; /** Some of the group could go on, if the conversation were no longer than this. */ holds?: number; /** The provider read it and doesn't want to answer. Nobody else is asked then. */ declined?: true; /** What it means for the next requests. */ rest?: Rest | null; constructor(text: string, status: number, limit?: OwnLimit) { super(text); this.status = status; if (limit) this.limit = limit } }

const LOOK_MS = 20_000
export async function getJson<T>(at: Access, url: string, headers: Record<string, string>, body?: unknown): Promise<T> {
  const r = await reach(at, () => pinned(at, url, { headers, body, signal: AbortSignal.timeout(LOOK_MS) }))
  if (r.status !== 200) throw await refusal(at, r)
  try { return await r.json<T>() } catch { throw new Refused(`${at.name} gave an answer the app doesn't understand. Is the address right?`, r.status) }
}

/** Sends the question. When the provider is busy it waits a little and tries twice more: nothing was answered yet, so nothing is paid twice. */
export async function post(at: Access, url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<Reply> {
  for (let tries = 0; ; tries++) {
    const r = await reach(at, () => pinned(at, url, { headers, body, signal }), signal)
    if (r.status === 200) { at.rooms?.(roomsOf(r.header)); return { ...r, body: whole(at, r.body, signal) } }
    const wait = Number(r.header('retry-after')) || 2 ** tries * 2
    const busy = r.status === 429 || r.status === 502 || r.status === 503 || r.status === 529
    if (!busy || at.hurry || tries >= 2 || wait > 20) throw await refusal(at, r)
    await r.text().catch(() => '')
    await new Promise<void>((done, stop) => {
      const t = setTimeout(done, wait * 1_000)
      signal.addEventListener('abort', () => { clearTimeout(t); stop(signal.reason as Error) }, { once: true })
    })
  }
}
/** A connection that breaks in the middle gets a sentence instead of a code. */
async function* whole(at: Access, body: AsyncIterable<Uint8Array>, signal: AbortSignal): AsyncGenerator<Uint8Array> {
  try { yield* body } catch (e) { if (signal.aborted) throw e; throw broken(new Refused(`${at.name} stopped in the middle of the answer.`, 0)) }
}
/** Requests that went out and still gave no answer. The words are there all the same, and the user should know. */
const WENT = new WeakMap<object, string[]>()
export function markSent(e: unknown, places: string[]): void { if (e && typeof e === 'object' && !(e instanceof Refused && e.unsent)) WENT.set(e, places) }
export const sentWith = (e: unknown): string[] => (e && typeof e === 'object' ? WENT.get(e) : undefined) ?? []
const NOBODY = /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ENETDOWN|EADDRNOTAVAIL|UND_ERR_CONNECT_TIMEOUT)$/
/** Nothing is wrong with the request: the way there, or the other side, has a problem. */
export const broken = (r: Refused): Refused => Object.assign(r, { rest: { kind: 'down' as const, until: null } })
const unsent = (r: Refused): Refused => Object.assign(broken(r), { unsent: true as const })
async function pinned(at: Access, url: string, options: NonNullable<Parameters<typeof http>[1]>): Promise<Reply> {
  if (at.kind !== 'company') return http(url, options)
  const pin = at.pin
  if (!pin) throw unsent(new Refused('Ask your company for a new line to join.', 0))
  try {
    return await http(url, { ...options, ca: pin.cert })
  } catch (e) {
    if (!certificateError(e) || options.signal?.aborted) throw e
    const cert = await renewedCertificate(url, pin.cert, options.signal).catch(() => {
      options.signal?.throwIfAborted()
      throw unsent(new Refused("Your company's server could not be reached. Check the connection and try again.", 0))
    })
    if (!cert) throw unsent(new Refused("The company's server shows another certificate than when you joined. Ask your company before you go on.", 0))
    if (cert === pin.cert) throw e
    const reply = await http(url, { ...options, ca: cert })
    pin.cert = cert
    // The answer is there already. If the new certificate can't be kept, the next start asks for it once more.
    try { pin.keep(cert) } catch { /* It holds until the app closes. */ }
    return reply
  }
}

async function reach<T>(at: Access, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try { return await run() } catch (e) {
    if (signal?.aborted || e instanceof Refused) throw e
    const code = (e as { code?: string }).code ?? ''
    if ((e as Error).name === 'TimeoutError' || (e as Error).name === 'AbortError') throw broken(new Refused(`${at.name} did not answer in time. Try again.`, 0))
    if (at.kind === 'ollama' && at.here) throw unsent(new Refused('Ollama is not running on this computer. Start it, then try again.', 0))
    if (/CERT|SSL|TLS|SELF_SIGNED/i.test(code) || (at.kind === 'company' && certificateError(e))) throw unsent(new Refused(`The connection to ${at.name} is not safe: its certificate could not be checked.`, 0))
    const nobody = new Refused(at.here ? `Nothing answers at ${at.address}. Start the server, then try again.` : `${at.name} can't be reached. Check the internet connection and the address.`, 0)
    throw NOBODY.test(code) ? unsent(nobody) : broken(nobody)
  }
}

export async function refusal(at: Access, r: Reply): Promise<Refused> {
  const text = await r.text(20_000).catch(() => '')
  let said = ''
  try {
    const all = JSON.parse(text) as unknown
    // Google puts its error into a list.
    const j = (Array.isArray(all) ? all[0] ?? {} : all) as { error?: string | { message?: string }; message?: string | { detail?: unknown }; detail?: unknown }
    said = typeof j.error === 'string' ? j.error : j.error?.message ?? (typeof j.message === 'string' ? j.message : typeof j.detail === 'string' ? j.detail : '')
  } catch { said = text.trim().startsWith('<') ? '' : text }
  return refused(at, r.status, said, r.header, text)
}
/** One sentence about what happened and what to do, then the provider's own words. */
export function refused(at: Access, status: number, said: string, head: (name: string) => string | null = () => null, raw = said): Refused {
  if (at.kind === 'company') {
    // The door uses a stream error without a status once it has sent queue comments.
    if (said === 'This device key was removed.') status = 401
    if (said === "The model on the company's server isn't running.") status = 503
    if (status === 400 && said === 'Choose a model from the model list.') status = 404
  }
  return Object.assign(inWords(at, status, said), { rest: restOf(status, at.address, head, raw) })
}
function inWords(at: Access, status: number, said: string): Refused {
  if (at.kind === 'company') {
    if (status === 401) return new Refused("Your company took this computer's key back. Ask them for a new line to join.", 401)
    if (status === 404) return new Refused("This model is no longer on your company's server. Choose another model.", 404)
    if (status === 503) return new Refused("Your company's server has no model available right now. Try again or choose another model.", 503)
  }
  const clean = (at.key ? said.replaceAll(at.key, 'your key') : said).replace(/\s+/g, ' ').trim().slice(0, 300)
  // Ollama says the same in its own words, with an address that is of no use here.
  if (status === 402 && at.kind.startsWith('ollama')) return new Refused('This model costs money at Ollama, and your account there has no credits. Add some at ollama.com/plans, or choose another model. Models that run on this computer stay free.', status)
  if (status === 401 && at.kind === 'ollama' && !at.key) return new Refused('This model runs at Ollama, and the Ollama program is not signed in. Sign in under Cloud models, then try again.', status)
  const what = status === 401 ? (at.key ? `${at.name} doesn't accept this key. Check it under Cloud models.` : `${at.name} wants a sign-in or a key.`)
    : status === 402 ? `Your credits at ${at.name} are used up, or this model needs a paid plan.`
    : status === 403 ? `${at.name} doesn't allow this for your account.`
    : status === 404 ? `${at.name} doesn't know this model or address.`
    : status === 413 ? 'This is too long for the model. Choose a larger window, or start a new chat.'
    : status === 429 ? `${at.name} asks to slow down, or your limit is used up. Try again later.`
    : status >= 500 ? `${at.name} has a problem right now. Try again in a moment.`
    : `${at.name} refused the request.`
  return new Refused(clean ? `${what} It says: ${clean}` : what, status)
}

/**
 * What a provider wants back exactly as it said it, such as signed thinking. It is kept in memory only, found again by the
 * words and calls of the turn. When it is missing, for example after a restart, the conversation still works without it.
 */
export class Keep {
  #all = new Map<string, unknown>()
  static id(text: string, calls: { tool: string; input: string }[]): string { return createHash('sha256').update(JSON.stringify([text.trim(), calls.map((c) => [c.tool, c.input])])).digest('base64') }
  static of(t: Turn): string { return Keep.id(t.content, (t.tool_calls ?? []).map((c) => ({ tool: c.function.name, input: c.function.arguments }))) }
  put(scope: string, text: string, calls: { tool: string; input: string }[], raw: unknown): void {
    this.#all.set(scope + Keep.id(text, calls), raw)
    if (this.#all.size > 2_000) this.#all.delete(this.#all.keys().next().value!)
  }
  get<T>(scope: string, t: Turn): T | undefined { return this.#all.get(scope + Keep.of(t)) as T | undefined }
}

/** Puts the provider's words for effort into ours. A provider with more steps loses the ones in between. */
export function levelsOf(names: readonly string[], canSkip = names.includes('none')): Partial<Record<Effort, Level>> {
  const pick = (...n: string[]): string | undefined => n.find((x) => names.includes(x))
  const low = pick('low', 'minimal'), high = pick('high', 'medium'), max = pick('max', 'xhigh')
  return { ...(canSkip ? { off: names.includes('none') ? 'none' : false } : {}), ...(low ? { low } : {}), ...(high ? { high } : {}), ...(max ? { max } : {}) }
}
/** Room for thinking and the answer. Some models think longer than asked, so it is generous, and still an end to what one answer can cost. `untold`: it may think, and nobody knows how to tell it not to. */
export function limitOf(effort: Effort, room: number | undefined, outputMax: number | null, free: number, untold = false): number {
  return Math.max(256, Math.min(outputMax ?? 32_000, free, (effort === 'off' && !untold ? 0 : Math.max(8_000, THINK_TOKENS[effort] * 2)) + (room ?? 8 * ANSWER_TOKENS)))
}
export function parsed(input: string): Record<string, unknown> {
  try { const v = JSON.parse(input) as unknown; return typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {} } catch { return {} }
}
