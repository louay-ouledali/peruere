import { createHash } from 'node:crypto'
import { localServer, shaOf, type Handler } from './local-server.ts'

export const SHA = 'a'.repeat(40)
export const range: (data: Buffer, total?: number) => Handler = (data, total = data.length) => (q, r) => {
  const m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '')
  if (!m) { r.writeHead(200, { 'content-length': data.length }).end(data); return }
  const from = Number(m[1]), piece = data.subarray(from, m[2] ? Number(m[2]) + 1 : undefined)
  r.writeHead(206, { 'content-range': `bytes ${from}-${from + piece.length - 1}/${total}` }).end(piece)
}
/** Behaves like the parts of Hugging Face the app uses. */
export async function hub() {
  const server = await localServer()
  const json = (v: unknown, status = 200, headers: Record<string, string> = {}): Handler => (_, r) => { r.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(v)) }
  const parts = { origin: server.origin, allowed: server.allowed, timeoutMs: 2_000 }
  return {
    ...server, json, parts,
    /** Puts a repo there. A file is its bytes, or a description that isn't true. */
    repo(id: string, files: Record<string, Buffer | { size?: unknown; sha?: string | null; data?: Buffer }>, more: Record<string, unknown> = {}) {
      const siblings = Object.entries(files).map(([rfilename, f]) => {
        const data = Buffer.isBuffer(f) ? f : f.data ?? Buffer.alloc(10)
        const size = Buffer.isBuffer(f) || f.size === undefined ? data.length : f.size
        const sha = Buffer.isBuffer(f) || f.sha === undefined ? shaOf(data) : f.sha
        server.special.set(`/${id}/resolve/${SHA}/${rfilename.split('/').map(encodeURIComponent).join('/')}`, range(data, Number(size)))
        return { rfilename, size, ...(sha === null ? {} : { lfs: { sha256: sha, size } }) }
      })
      server.special.set(`/api/models/${id}?blobs=true`, json({ id, sha: SHA, downloads: 5, likes: 2, gated: false, lastModified: '2026-11-13T10:49:42.000Z', tags: ['gguf'], cardData: { license: 'apache-2.0' }, siblings: [{ rfilename: 'README.md', size: 5 }, ...siblings], ...more }))
    },
    /** Bytes of files that were asked for. */
    asked: (part = '/resolve/') => server.seen.filter((s) => s.path.includes(part) && s.range).reduce((n, s) => { const [a, b] = s.range!.slice(6).split('-').map(Number); return n + (b ? b - a! + 1 : 0) }, 0),
    sum: (b: Buffer) => createHash('sha256').update(b).digest('hex'),
  }
}
