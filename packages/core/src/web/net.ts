import { lookup } from 'node:dns/promises'
import { Agent as PlainAgent, request as plain, type IncomingMessage } from 'node:http'
import { Agent as SecureAgent, request as secure } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'

/** How the app names itself to the web. In this one place, because the real name is decided at the release. */
export const USER_AGENT = 'LocalAssistant/0.1'

export interface Got { /** Where it ended after redirects. */ address: string; status: number; type: string; charset: string | null; data: Buffer; /** There was more than the limit. */ cut: boolean; retryAfter: string | null }
export interface Ask { signal?: AbortSignal; /** The most bytes, after unpacking. */ most?: number; ms?: number; accept?: string; /** More than the limit is an error, because half of it is worth nothing. */ whole?: boolean }
export interface NetOptions {
  resolve?: (host: string) => Promise<string[]>
  /** For tests: where a checked address is really found. */
  route?: (ip: string, port: number) => { host: string; port: number }
}
/** A sentence for the model and the user, not a fault of the app. */
export class Refused extends Error {}

const HOPS = 5
const CLOSED = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) CLOSED.addSubnet(net, bits, 'ipv4')
// Everything outside 2000::/3 is refused anyway. These lie inside, and some of them wrap an IPv4 address.
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) CLOSED.addSubnet(net, bits, 'ipv6')
const OPEN6 = new BlockList()
OPEN6.addSubnet('2000::', 3, 'ipv6')

/** The home network can have addresses that look public, above all with IPv6. */
function ownNetworks(): BlockList {
  const own = new BlockList()
  for (const a of Object.values(networkInterfaces()).flatMap((x) => x ?? [])) {
    // This computer itself is closed above. As a network, ::1 would cover every IPv4 address in its mapped form.
    if (a.internal) continue
    const bits = Number(a.cidr?.split('/')[1]), v6 = a.family === 'IPv6'
    try { own.addSubnet(a.address, v6 ? Math.min(bits || 64, 64) : bits || 32, v6 ? 'ipv6' : 'ipv4') } catch { /* an address without a network */ }
  }
  return own
}
/** Only addresses anyone on the internet can reach. */
export function isPublic(ip: string, own: BlockList = ownNetworks()): boolean {
  const kind = isIP(ip)
  if (kind === 4) return !CLOSED.check(ip, 'ipv4') && !own.check(ip, 'ipv4')
  return kind === 6 && !ip.includes('%') && OPEN6.check(ip, 'ipv6') && !CLOSED.check(ip, 'ipv6') && !own.check(ip, 'ipv6')
}

/** The address in its one spelling, or a sentence that says why it is not opened. */
export function webAddress(text: string): URL {
  let at: URL
  try { at = new URL(text) } catch { throw new Refused('This is not a complete address.') }
  if (at.protocol !== 'https:' && at.protocol !== 'http:') throw new Refused('Only pages on the web can be opened.')
  if (at.username || at.password) throw new Refused('This address has a name or password in it, so it is not opened.')
  if (at.port) throw new Refused('This address points to an unusual port, so it is not opened.')
  if (text.length > 4_000) throw new Refused('This address is too long.')
  at.hash = ''
  return at
}

const bare = (host: string): string => host.replace(/^\[|\]$/g, '')

/** Fetches from the web: no cookies, no sign-in, nothing inside this computer or the home network, not by a name and not by a redirect. */
export class Net {
  #o: NetOptions
  #agents = { 'http:': new PlainAgent({ keepAlive: true, maxSockets: 6, timeout: 15_000 }), 'https:': new SecureAgent({ keepAlive: true, maxSockets: 6, timeout: 15_000 }) }
  constructor(options: NetOptions = {}) { this.#o = options }
  close(): void { for (const a of Object.values(this.#agents)) a.destroy() }

  /** One address of this host. All of them have to be public, and the connection goes to the one that was checked, so a name can't change its mind in between. */
  async #find(host: string): Promise<string> {
    const name = bare(host)
    let all: string[]
    try { all = isIP(name) ? [name] : this.#o.resolve ? await this.#o.resolve(name) : (await lookup(name, { all: true })).map((a) => a.address) } catch { throw new Refused(`The site ${name} was not found.`) }
    const own = ownNetworks()
    if (!all.length || !all.every((ip) => isPublic(ip, own))) throw new Refused('This address leads into this computer or the home network, so it is not opened.')
    return all.find((ip) => isIP(ip) === 4) ?? all[0]!
  }

  async get(address: string, ask: Ask = {}): Promise<Got> {
    const { ms = 8_000 } = ask
    const limit = AbortSignal.timeout(ms), signal = ask.signal ? AbortSignal.any([ask.signal, limit]) : limit
    try {
      let at = webAddress(address)
      for (let hop = 0; hop <= HOPS; hop++) {
        const res = await this.#request(at, ask, signal)
        const status = res.statusCode ?? 0, next = res.headers.location
        if (status >= 300 && status < 400 && next) { res.destroy(); at = webAddress(new URL(next, at).href); continue }
        const [type = '', ...more] = (res.headers['content-type'] ?? '').toLowerCase().split(';')
        const charset = more.map((m) => /^\s*charset\s*=\s*"?([\w-]+)/.exec(m)?.[1]).find(Boolean) ?? null
        return { address: at.href, status, type: type.trim(), charset, retryAfter: res.headers['retry-after'] ?? null, ...await body(res, ask, signal) }
      }
      throw new Refused('This page sends in circles.')
    } catch (e) {
      ask.signal?.throwIfAborted()
      if (e instanceof Refused) throw e
      if (limit.aborted) throw new Refused('This site took too long to answer.')
      throw new Refused('This site could not be reached.')
    }
  }

  /** One request with a key to an address the user typed: public addresses over https only, and no redirect is followed. */
  async send(address: string, o: { method?: string; headers: Record<string, string>; body?: unknown; signal: AbortSignal }): Promise<{ status: number; text: string; retryAfter: string | null }> {
    const at = webAddress(address)
    if (at.protocol !== 'https:') throw new Refused('Only addresses that begin with https are used with a key.')
    const data = o.body === undefined ? undefined : Buffer.isBuffer(o.body) ? o.body : Buffer.from(JSON.stringify(o.body))
    const res = await this.#request(at, {}, o.signal, { method: o.method ?? (data ? 'POST' : 'GET'), headers: { ...(data && !Buffer.isBuffer(o.body) ? { 'content-type': 'application/json' } : {}), ...o.headers, ...(data ? { 'content-length': String(data.length) } : {}) }, data })
    const { data: got } = await body(res, { most: 8 * 2 ** 20, whole: true }, o.signal)
    return { status: res.statusCode ?? 0, text: got.toString('utf8'), retryAfter: res.headers['retry-after'] ?? null }
  }

  async #request(at: URL, ask: Ask, signal: AbortSignal, more?: { method: string; headers: Record<string, string>; data: Buffer | undefined }): Promise<IncomingMessage> {
    const ip = await this.#find(at.hostname), safe = at.protocol === 'https:', port = safe ? 443 : 80
    signal.throwIfAborted()
    const to = this.#o.route?.(ip, port) ?? { host: ip, port }
    return new Promise((resolve, reject) => {
      const req = (safe ? secure : plain)({
        host: to.host, port: to.port, path: at.pathname + at.search, method: more?.method ?? 'GET', signal, agent: this.#agents[at.protocol as 'http:'],
        // The certificate has to belong to the name, although the connection goes to the address.
        ...(safe && !isIP(bare(at.hostname)) ? { servername: at.hostname } : {}),
        headers: { host: at.host, 'user-agent': USER_AGENT, accept: ask.accept ?? 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5', 'accept-encoding': 'gzip, br, deflate', 'accept-language': '*', ...more?.headers },
      }, resolve)
      req.on('error', reject)
      req.end(more?.data)
    })
  }
}

/** Reads until the limit and lets go of the rest. The limit counts what comes out of the packing, so a small bomb stays small. */
async function body(res: IncomingMessage, { most = 3 * 2 ** 20, whole }: Ask, signal: AbortSignal): Promise<{ data: Buffer; cut: boolean }> {
  const how = res.headers['content-encoding']?.trim().toLowerCase()
  const unpack = how === 'gzip' || how === 'x-gzip' ? createGunzip() : how === 'br' ? createBrotliDecompress() : how === 'deflate' ? createInflate() : null
  if (how && how !== 'identity' && !unpack) { res.destroy(); throw new Refused('This site answered in a way that can\'t be read.') }
  if (unpack) { res.on('error', (e) => unpack.destroy(e)); res.pipe(unpack) }
  const parts: Buffer[] = []
  let size = 0, cut = false
  try {
    for await (const b of (unpack ?? res) as AsyncIterable<Buffer>) {
      signal.throwIfAborted()
      parts.push(b)
      if ((size += b.length) > most) { cut = true; break }
    }
  } finally { unpack?.destroy(); if (cut || signal.aborted) res.destroy() }
  if (cut && whole) throw new Refused('This is too large.')
  return { data: Buffer.concat(parts).subarray(0, most), cut }
}

/** The words of a page, in whatever letters the site uses. */
export function decode(data: Buffer, charset: string | null): string {
  const said = charset ?? /<meta[^>]{0,200}?charset\s*=\s*["']?\s*([\w-]+)/i.exec(data.subarray(0, 4_096).toString('latin1'))?.[1] ?? 'utf-8'
  const mark = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf ? 'utf-8' : said
  try { return new TextDecoder(mark).decode(data) } catch { return new TextDecoder().decode(data) }
}
