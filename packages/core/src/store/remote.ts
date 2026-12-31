import { setTimeout as wait } from 'node:timers/promises'
import { USER_AGENT } from '../web/net.ts'
import { hubAnswer, HubBreak, hubFetch, isHub } from './hub-requests.ts'
import type { Source } from './gguf.ts'

export interface RemoteOptions { /** Checked for every address, also the ones a server sends us on to. */ allowed: (url: URL) => boolean; timeoutMs: number; hubCache?: string; signal?: AbortSignal; /** Who is asked, for the sentences. */ who?: string; /** What a no means there. */ gone?: string }

/** The place can't be reached or doesn't want to answer now. The message goes to the user. */
export class Unreachable extends Error {}
/** There is an answer, and it is no. */
export class Refused extends Error {}

/** One request. It carries no key, no cookie, and nothing about the person. The name it gives is a general one. */
const WHO = 'Hugging Face'
async function ask(first: string, o: RemoteOptions, headers: Record<string, string>, signal: AbortSignal): Promise<Response> {
  let url = new URL(first)
  for (let hops = 0; hops < 6; hops++) {
    if (!o.allowed(url)) throw new Refused(`The request was sent on to ${url.hostname}, which is not an official source. It was stopped.`)
    const r = await hubFetch(url, { redirect: 'manual', credentials: 'omit', signal, headers: { 'user-agent': USER_AGENT, 'accept-language': 'en', ...headers } })
    if (r.status === 200 || r.status === 206 || r.status === 304 && headers['if-none-match']) return r
    await r.body?.cancel()
    const to = r.headers.get('location')
    if (r.status >= 300 && r.status < 400 && to && URL.canParse(to, url.href)) { url = new URL(to, url); continue }
    if (r.status === 429) throw new Unreachable(`${o.who ?? WHO} asks for a break, because too much was asked in a short time. Try again ${pause(r.headers)}.`)
    // It answers 401 for something that doesn't exist, too.
    if (r.status === 401 || r.status === 403 || r.status === 404 || r.status === 410) throw new Refused(o.gone ?? 'This model is no longer there, or it is only open to people who sign in.')
    throw new Unreachable(`${o.who ?? WHO} has a problem right now. Try again later.`)
  }
  throw new Refused('The source sends the request in circles.')
}
/** `Retry-After` in seconds, or the `t` of the newer `RateLimit` header. */
function pause(h: Headers): string {
  const s = Number(h.get('retry-after') ?? /\bt=(\d+)/.exec(h.get('ratelimit') ?? '')?.[1])
  return s > 0 && s < 86_400 ? (s <= 60 ? 'in a minute' : `in ${Math.ceil(s / 60)} minutes`) : 'in a few minutes'
}

/** Takes the body, and stops as soon as it is longer than it may be, whatever the server said about its length. */
async function body(r: Response, most: number): Promise<Buffer | null> {
  const parts: Uint8Array[] = []
  let length = 0
  for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) { length += c.length; if (length > most) return null; parts.push(c) }
  return Buffer.concat(parts)
}

/** Runs a request with its time limit, and turns every way a connection can fail into one plain sentence. */
async function guarded<T>(o: RemoteOptions, signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const limit = AbortSignal.timeout(o.timeoutMs)
  const signals = [limit, signal, o.signal].filter((s): s is AbortSignal => !!s)
  try { return await run(signals.length > 1 ? AbortSignal.any(signals) : limit) } catch (e) {
    if (e instanceof Unreachable || e instanceof Refused || e instanceof HubBreak) throw e
    if (limit.aborted || signal?.aborted) throw new Unreachable(`${o.who ?? WHO} takes too long to answer. Try again later.`, { cause: e })
    throw new Unreachable(`${o.who ?? WHO} can't be reached. Check the internet connection, then try again.`, { cause: e })
  }
}

function small(url: string, o: RemoteOptions, headers: Record<string, string>, most: number, signal: AbortSignal, verify?: (r: Response) => Promise<void>) {
  const address = new URL(url)
  if (!o.allowed(address)) throw new Refused('This address is not an official source.')
  const fromHub = isHub(address), cachedLimit = fromHub && headers.accept === 'application/json' ? Math.max(most, 16e6) : most
  const load = async (etag?: string) => {
    const r = await ask(url, o, { ...headers, ...(etag ? { 'if-none-match': etag } : {}) }, signal)
    if (r.status === 304) return { data: null, headers: r.headers, unchanged: true }
    await verify?.(r)
    const data = await body(r, cachedLimit)
    if (fromHub && data && headers.accept === 'application/json') {
      try {
        const parsed: unknown = JSON.parse(data.toString('utf8'))
        if (address.pathname === '/api/models' && !Array.isArray(parsed)) throw new Error('Expected a list')
      } catch {
        throw new Unreachable('Hugging Face gave an answer the app could not read. Try again later.')
      }
    }
    return { data, headers: r.headers, unchanged: false }
  }
  if (fromHub) return hubAnswer(url, headers, cachedLimit, o.hubCache, load).then((r) => r && r.data.length <= most ? r : null)
  return load().then((r) => r.data && { data: r.data, headers: r.headers, notice: undefined })
}

export const getJson = async (url: string, o: RemoteOptions, most: number): Promise<unknown> => (await getPage(url, o, most)).data
/** A cursor is the mark of the following page. */
export function getPage(url: string, o: RemoteOptions, most: number): Promise<{ data: unknown; next: string | null; notice?: string }> {
  return guarded(o, undefined, async (signal) => {
    const result = await small(url, o, { accept: 'application/json' }, most, signal)
    if (!result) throw new Refused('The answer is far too long, so it was not read.')
    const to = /<([^<>]{1,4000})>;\s*rel="next"/.exec(result.headers.get('link') ?? '')?.[1]
    const next = to && URL.canParse(to) ? new URL(to).searchParams.get('cursor') : null
    try { return { data: JSON.parse(result.data.toString('utf8')), next, notice: result.notice } }
    catch { throw new Unreachable(`${o.who ?? WHO} gave an answer the app can't read. Try again later.`) }
  })
}

/** A text file, or null when it isn't there or far too long. */
export const getText = (url: string, o: RemoteOptions, most: number): Promise<string | null> => guarded(o, undefined, async (signal) => {
  try { return (await small(url, o, { accept: 'text/plain' }, most, signal))?.data.toString('utf8') ?? null }
  catch (e) { if (e instanceof Refused) return null; throw e }
})

/** A small file as it is, or null when it is longer than it may be. */
export const getBytes = (url: string, o: RemoteOptions, most: number): Promise<Buffer | null> => guarded(o, undefined, async (signal) =>
  (await small(url, o, { accept: 'image/*' }, most, signal))?.data ?? null)
/** How much may still be read for one model, over all its files. */
export interface Budget { left: number; signal: AbortSignal }
export class TooMuch extends Error {}

/** A file on the server, of which only small pieces are fetched. With `step` 0 never more than asked. */
export function remoteFile(file: { name: string; url: string; bytes: number }, o: RemoteOptions, budget: Budget, step = 128 * 1024): Source {
  // Most heads are short, some are 20 MB. Pieces that grow need few requests for the long ones and waste little on the short ones.
  const get = async (offset: number, length: number): Promise<Buffer> => {
    if ((budget.left -= length) < 0) throw new TooMuch()
    return guarded(o, budget.signal, async (signal) => {
      const headers = { range: `bytes=${offset}-${offset + length - 1}`, 'accept-encoding': 'identity' }
      const result = await small(file.url, o, headers, length, signal, async (r) => {
        if (r.status !== 206) {
          await r.body?.cancel()
          throw new Refused(`${file.name} is not the file that was announced.`)
        }
      })
      const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(result?.headers.get('content-range') ?? '')
      if (!result || Number(range?.[1]) !== offset || Number(range?.[2]) !== file.bytes)
        throw new Refused(`${file.name} is not the file that was announced.`)
      return result.data
    })
  }
  return {
    name: file.name, size: file.bytes, chunk: 4_096,
    async read(offset, length) {
      const want = Math.min(Math.max(length, step), file.bytes - offset)
      step = Math.min(step * 2, 4 * 1024 ** 2)
      try { return await get(offset, want) } catch (e) {
        if (!(e instanceof Unreachable) || budget.signal.aborted) throw e
        // One hiccup among dozens of small requests is normal.
        await wait(300)
        return await get(offset, want)
      }
    },
  }
}
