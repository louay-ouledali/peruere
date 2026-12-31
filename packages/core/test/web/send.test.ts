import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Net } from '../../src/web/net.ts'

// The stand server speaks plain http. Everything else, the check of the address too, is the real thing.
vi.mock('node:https', async () => {
  const http = await import('node:http')
  return { request: (o: Record<string, unknown>, then: (res: IncomingMessage) => void) => http.request({ ...o, agent: undefined }, then), Agent: http.Agent }
})

const NAMES: Record<string, string[]> = { 'good.test': ['93.184.215.14'], 'home.test': ['192.168.1.1'], 'half.test': ['93.184.215.14', '127.0.0.1'] }
let server: Server, net: Net
const seen: { method: string; path: string; headers: IncomingMessage['headers']; body: string }[] = []
beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (d: Buffer) => { body += d.toString() }).on('end', () => {
      seen.push({ method: req.method!, path: req.url!, headers: req.headers, body })
      if (req.url === '/away') return void res.writeHead(302, { location: 'http://127.0.0.1/secret' }).end()
      if (req.url === '/big') return void res.writeHead(200).end(Buffer.alloc(9 * 2 ** 20))
      res.writeHead(207, { 'retry-after': '5' }).end('done')
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address() as AddressInfo
  net = new Net({ resolve: async (h) => NAMES[h] ?? Promise.reject(new Error('no')), route: () => ({ host: '127.0.0.1', port }) })
})
afterAll(() => { net.close(); server.closeAllConnections(); server.close() })
const go = (address: string, o: { method?: string; body?: unknown } = {}) => net.send(address, { headers: { authorization: 'Basic abc' }, signal: AbortSignal.timeout(5_000), ...o })

describe('a request with a key to an address the user typed', () => {
  it('sends the method, the key and the words, and gives the answer back', async () => {
    expect(await go('https://good.test/dav/x?y=1', { method: 'PROPFIND', body: Buffer.from('<a/>') })).toEqual({ status: 207, text: 'done', retryAfter: '5' })
    expect(seen.at(-1)).toMatchObject({ method: 'PROPFIND', path: '/dav/x?y=1', body: '<a/>' }); expect(seen.at(-1)!.headers).toMatchObject({ authorization: 'Basic abc', host: 'good.test', 'content-length': '4' })
    await go('https://good.test/new', { body: { a: 'ä' } }); expect(seen.at(-1)).toMatchObject({ method: 'POST', body: '{"a":"ä"}' }); expect(seen.at(-1)!.headers['content-type']).toBe('application/json')
    await go('https://good.test/'); expect(seen.at(-1)!.method).toBe('GET')
  })
  it('follows no redirect', async () => { const n = seen.length; expect((await go('https://good.test/away')).status).toBe(302); expect(seen.length).toBe(n + 1) })
  it.each(['http://good.test/', 'https://127.0.0.1/', 'https://192.168.1.1/', 'https://[::1]/', 'https://home.test/', 'https://half.test/', 'https://good.test:8443/', 'https://a:b@good.test/'])('sends nothing to %s', async (address) => {
    const n = seen.length; await expect(go(address)).rejects.toThrow(); expect(seen.length).toBe(n)
  })
  it('refuses an answer that is too large, rather than giving half of it', async () => { await expect(go('https://good.test/big')).rejects.toThrow('too large') })
})
