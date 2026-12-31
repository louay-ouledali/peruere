import type { Socket } from 'node:net'
import type { Fetch, Reply } from '../web/gate.ts'
import { Refused, USER_AGENT } from '../web/net.ts'
import { Gone, SaidNo, type Key } from './line.ts'

/** What a line to a service is made of. `address`: the one the user typed, without a slash at its end. `fetch` goes there and nowhere else: it follows no redirect. */
export interface Ends { key: Key; address: () => Promise<string>; user: string; fetch: Fetch; now: () => number; client?: () => Promise<{ client: string; secret: string }>; /** Only for what doesn't speak HTTP, and only for the tests. */ dial?: (host: string, port: number) => Socket
  /** Set while the service is being connected: the key is what the user typed. */ first?: true
  /** For a key that is replaced each time it is used: the new one has to be kept. */ renewed?: (key: string) => Promise<void> }
export type Obj = Record<string, unknown>
export const object = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {}), list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(object) : [])
export const word = (v: unknown, most = 300): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, most) : undefined)
export const some = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as Partial<T>
/** The most letters of one long text, and the most bytes of one answer. */
export const MANY = 60_000, LARGE = 8 * 2 ** 20

/** One request to a service. Every way it can fail ends in a sentence that says what to do. */
export async function asked(name: string, fetch: Fetch, url: string, o: { method?: Parameters<Fetch>[1]['method']; headers: Record<string, string>; body?: unknown; signal: AbortSignal; /** Statuses that are an answer for the caller. */ fine?: number[] }): Promise<Reply> {
  const { fine = [], signal, headers, ...rest } = o
  const r = await fetch(url, { ...rest, headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...headers }, signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) })
    // What the guarded door refuses has its own sentence, and it says more than "can't be reached".
    .catch((e: unknown) => { if (e instanceof Refused) throw new SaidNo(`${name}: ${e.message.replace('This site', 'The server')}`); throw e })
  if ((r.status >= 200 && r.status < 300) || fine.includes(r.status)) {
    if (r.text.length >= LARGE) throw new SaidNo(`${name} sent too much at once. Ask for less.`)
    return r
  }
  if (r.status === 401) throw new Gone(`${name} doesn't accept the key any more. Make a new one there and enter it again.`)
  if (r.status === 403) throw new SaidNo(`${name} doesn't allow that with this key. The user can give the key more rights there, or do it themselves.`)
  if (r.status === 404 || r.status === 410) throw new SaidNo(`This is not there at ${name}. Look it up again.`)
  if (r.status === 429) throw new SaidNo(`${name} was asked too often. Wait a minute, then try it once more.`)
  if (r.status >= 300 && r.status < 400) throw new SaidNo(`${name} sends to another address. The user has to enter the right one.`)
  if (r.status >= 400 && r.status < 500) throw new SaidNo(`${name} said no (${r.status}).`)
  throw new Error(`${name} answered with an error (${r.status}).`)
}
export function read(name: string, text: string): unknown { try { return JSON.parse(text || 'null') as unknown } catch { throw new Error(`${name} gave an answer that can't be read.`) } }
