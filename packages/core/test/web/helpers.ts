import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Fetch } from '../../src/web/gate.ts'
import { Web, type WebOptions } from '../../src/web/web.ts'

/** The smallest picture that counts as one: a real head of a PNG, 640 by 480. */
export const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.from([0, 0, 2, 128, 0, 0, 1, 224, 8, 2, 0, 0, 0]), Buffer.alloc(40)])
export const you = (web: object[]): string => JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify({ results: { web } }) }] } })
/** What Keenable answers. */
export const keen = (results: object[]): string => JSON.stringify({ results })
export const recipe = (name: string, more: object = {}): string => `<html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name, image: '/big.png', totalTime: 'PT30M', recipeYield: '4', recipeIngredient: ['6 eggs', 'Salt'], recipeInstructions: 'Cook.', aggregateRating: { ratingValue: 4.5, ratingCount: 10 }, ...more })}</script></head><body><main><p>${'A very good dish with eggs. '.repeat(20)}</p></main></body></html>`

/** A small internet on this computer: sites by their address, and services that answer from a list. No test asks the real one. */
export interface World { web: Web; folder: string; db: DatabaseSync; opened: string[]; asked: { url: string; body: unknown; headers: Record<string, string> }[]; sites: Record<string, string | Buffer | { status?: number; type?: string; body?: string | Buffer; to?: string; wait?: number }>; services: Record<string, (url: URL, body: unknown) => { status?: number; text: string; retryAfter?: string; wait?: number }>; end(): Promise<void>; options: Partial<WebOptions> }
/** `connected`: searches of the whole web that the user turned on. Without one only open sources are asked. */
export async function world(more: Partial<WebOptions> = {}, connected: string[] = ['keenable', 'you']): Promise<World> {
  const folder = mkdtempSync(join(tmpdir(), 'web-')), db = new DatabaseSync(':memory:')
  // The first search of the whole web knows nothing here, unless a test says otherwise.
  const w = { folder, db, opened: [], asked: [], sites: {}, services: { 'api.keenable.ai': () => ({ text: '{"results":[]}' }) } } as unknown as World
  const server: Server = createServer((req, res) => {
    const at = `${req.headers.host}${req.url}`
    w.opened.push(at)
    const s = w.sites[at], o = typeof s === 'string' || Buffer.isBuffer(s) ? { body: s } : s
    if (!o) return void res.writeHead(404).end()
    const type = 'type' in o && o.type ? o.type : Buffer.isBuffer(o.body) ? 'image/png' : 'text/html; charset=utf-8'
    setTimeout(() => { if ('to' in o && o.to) res.writeHead(302, { location: o.to }).end(); else res.writeHead('status' in o ? o.status ?? 200 : 200, { 'content-type': type }).end(o.body) }, 'wait' in o ? o.wait : 0)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address() as AddressInfo
  const fetch: Fetch = async (url, o) => {
    const u = new URL(url), answer = w.services[u.hostname]
    w.asked.push({ url, body: o.body, headers: o.headers })
    const r = answer?.(u, o.body) ?? { status: 500, text: '' }
    if (r.wait) await new Promise<void>((ok, no) => { const t = setTimeout(ok, r.wait); o.signal.addEventListener('abort', () => { clearTimeout(t); no(o.signal.reason as Error) }, { once: true }) })
    return { status: r.status ?? 200, text: r.text, retryAfter: r.retryAfter ?? null }
  }
  // Addresses are written with http here, because a test has no certificate.
  w.options = { breath: 0, fetch, net: { resolve: async (h) => (h.startsWith('home') ? ['192.168.1.1'] : ['93.184.215.14']), route: () => ({ host: '127.0.0.1', port }) }, ...more }
  w.web = new Web({ db, folder, ...w.options })
  for (const service of connected) await w.web.set({ service, on: true })
  w.end = async () => { w.web.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
  return w
}
