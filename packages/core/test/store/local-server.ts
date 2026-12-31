import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { DownloadFile } from '../../src/store/downloads.ts'

export type Handler = (q: IncomingMessage, r: ServerResponse, tries: number) => void
export const shaOf = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

/** Hands out bytes like the real sources do, or whatever a test puts in `special`. */
export async function localServer() {
  const files = new Map<string, Buffer>()
  const special = new Map<string, Handler>()
  const seen: { path: string; range: string | undefined; headers: IncomingMessage['headers'] }[] = []
  const server = createServer((q, r) => {
    const name = q.url!
    seen.push({ path: name, range: q.headers.range, headers: q.headers })
    const own = special.get(name)
    if (own) return own(q, r, seen.filter((s) => s.path === name).length)
    send(q, r, files.get(name))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    origin, files, special, seen,
    allowed: (u: URL): boolean => u.origin === origin,
    add(name: string, data: Buffer): DownloadFile { files.set(`/${name}`, data); return { name, url: `${origin}/${name}`, bytes: data.length, sha256: shaOf(data) } },
    close: () => new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections() }),
  }
}

export function send(q: IncomingMessage, r: ServerResponse, data: Buffer | undefined): void {
  if (!data) { r.writeHead(404).end(); return }
  const at = Number(/^bytes=(\d+)-$/.exec(q.headers.range ?? '')?.[1] ?? 0)
  if (at >= data.length) { r.writeHead(416).end(); return }
  r.writeHead(q.headers.range ? 206 : 200, { 'content-length': data.length - at, ...(q.headers.range ? { 'content-range': `bytes ${at}-${data.length - 1}/${data.length}` } : {}) }).end(data.subarray(at))
}
/** Sends the first bytes and then nothing more. */
export const half = (data: Buffer, bytes: number, then: 'cut' | 'hang'): Handler => (_, r) => { r.writeHead(200, { 'content-length': data.length }); r.write(data.subarray(0, bytes), () => { if (then === 'cut') setTimeout(() => r.destroy(), 30) }) }

export async function until(test: () => boolean, ms = 5_000): Promise<void> {
  for (const end = Date.now() + ms; !test();) { if (Date.now() > end) throw new Error('Waited too long.'); await new Promise((ok) => setTimeout(ok, 5)) }
}
