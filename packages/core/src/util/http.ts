import { X509Certificate } from 'node:crypto'
import { request as plain, type IncomingMessage } from 'node:http'
import { request as secure } from 'node:https'
import { checkServerIdentity } from 'node:tls'

export interface Reply { status: number; header(name: string): string | null; body: AsyncIterable<Uint8Array>; text(limit?: number): Promise<string>; json<T>(): Promise<T> }

/**
 * One request. The built-in `fetch` gives up when the first word takes longer than five minutes, which a slow computer
 * needs for a long text, so this waits as long as the caller does. It never follows a redirect: a key goes to the address
 * the user knows and nowhere else.
 */
export function http(url: string, options: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'PROPFIND' | 'REPORT'; headers?: Record<string, string>; /** Bytes go as they are, everything else as JSON. */ body?: unknown; signal?: AbortSignal; ca?: string } = {}): Promise<Reply> {
  const { method = options.body === undefined ? 'GET' : 'POST', headers = {}, signal } = options
  const data = options.body === undefined ? null : Buffer.isBuffer(options.body) ? options.body : Buffer.from(JSON.stringify(options.body))
  return new Promise((resolve, reject) => {
    const at = new URL(url)
    const leaf = options.ca ? new X509Certificate(options.ca).raw : undefined
    if (leaf && at.protocol !== 'https:') throw new Error('A certificate requires HTTPS.')
    // Use a fresh TLS session so the peer is checked on every pinned request.
    const trust = leaf ? {
      ca: options.ca, allowPartialTrustChain: true, rejectUnauthorized: true, agent: false as const,
      checkServerIdentity: (host: string, cert: Parameters<typeof checkServerIdentity>[1]) => {
        if (!leaf.equals(cert.raw)) return Object.assign(new Error('The peer certificate changed.'), { code: 'ERR_CERT_CHANGED' })
        return checkServerIdentity(host, cert)
      },
    } : {}
    const req = (at.protocol === 'https:' ? secure : plain)(at, { ...trust, method, signal, headers: { ...(data ? { 'content-type': Buffer.isBuffer(options.body) ? 'application/octet-stream' : 'application/json', 'content-length': data.length } : {}), ...headers } }, (res: IncomingMessage) => {
      const text = async (limit = 32 * 2 ** 20): Promise<string> => {
        const parts: Buffer[] = []
        let size = 0
        for await (const b of res as AsyncIterable<Buffer>) { parts.push(b); if ((size += b.length) > limit) { res.destroy(); break } }
        return Buffer.concat(parts).toString('utf8').slice(0, limit)
      }
      resolve({ status: res.statusCode ?? 0, header: (name) => { const v = res.headers[name.toLowerCase()]; return Array.isArray(v) ? v.join(', ') : v ?? null }, body: res, text, json: async <T>() => JSON.parse(await text()) as T })
    })
    req.on('error', reject)
    req.end(data ?? undefined)
  })
}

/** Splits a stream into its lines, whatever way the bytes are cut. */
export async function* linesOf(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let rest = ''
  for await (const bytes of body) {
    rest += decoder.decode(bytes, { stream: true })
    let at: number
    while ((at = rest.indexOf('\n')) >= 0) { yield rest.slice(0, at).replace(/\r$/, ''); rest = rest.slice(at + 1) }
  }
  if (rest.trim()) yield rest
}
/** The data lines of a server-sent event stream. */
export async function* serverEvents(body: AsyncIterable<Uint8Array>, comment?: (line: string) => void): AsyncGenerator<string> {
  for await (const line of linesOf(body)) {
    if (line.startsWith('data:')) yield line.slice(5).trim()
    else if (line.startsWith(':')) comment?.(line.slice(1).trim())
  }
}
