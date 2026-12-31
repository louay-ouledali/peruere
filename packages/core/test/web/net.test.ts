import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { decode, isPublic, Net, webAddress } from '../../src/web/net.ts'

const NAMES: Record<string, string[]> = { 'good.test': ['93.184.215.14'], 'home.test': ['192.168.1.1'], 'half.test': ['93.184.215.14', '127.0.0.1'], 'six.test': ['::1'] }
let server: Server, net: Net, seen: { path: string; headers: Record<string, unknown> }[] = [], flips = 0
beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ path: req.url!, headers: req.headers })
    const go = (to: string): void => { res.writeHead(302, { location: to, 'set-cookie': 'a=b' }).end() }
    if (req.url === '/in') return go('http://127.0.0.1/secret')
    if (req.url === '/in-by-name') return go('http://home.test/')
    if (req.url === '/file') return go('file:///C:/Windows/win.ini')
    if (req.url === '/circle') return go('/circle')
    if (req.url === '/next') return go('/fine')
    if (req.url === '/slow') return
    if (req.url === '/bomb') return void res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }).end(gzipSync(Buffer.alloc(50 * 2 ** 20)))
    if (req.url === '/broken') return void res.writeHead(200, { 'content-encoding': 'gzip' }).end('this is not gzip')
    res.writeHead(200, { 'content-type': 'text/html; charset=windows-1252' }).end(Buffer.from('caf\xe9', 'latin1'))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address() as AddressInfo
  net = new Net({ resolve: async (h) => (h === 'flip.test' ? [flips++ ? '127.0.0.1' : '93.184.215.14'] : NAMES[h] ?? Promise.reject(new Error('no'))), route: () => ({ host: '127.0.0.1', port }) })
})
afterAll(() => { net.close(); server.closeAllConnections(); server.close() })

describe('where a request may go', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', '::ffff:127.0.0.1', '::ffff:8.8.8.8', 'fe80::1', 'fd00::1', 'ff02::1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:1::', '2001:db8::1', 'fe80::1%eth0', 'nonsense'])('not to %s', (ip) => { expect(isPublic(ip)).toBe(false) })
  it.each(['93.184.215.14', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111'])('to %s', (ip) => { expect(isPublic(ip)).toBe(true) })
  it.each(['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://0177.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://home.test/', 'http://half.test/', 'http://six.test/', 'http://good.test/in', 'http://good.test/in-by-name'])('refuses %s', async (a) => {
    seen = []
    await expect(net.get(a)).rejects.toThrow('home network')
    expect(seen.filter((s) => !s.path.startsWith('/in'))).toEqual([])
  })
  it.each(['file:///etc/passwd', 'ftp://good.test/', 'javascript:alert(1)', 'data:text/html,x', 'http://user:word@good.test/', 'http://good.test:8080/', 'good.test', `http://good.test/${'a'.repeat(5_000)}`])('refuses the address %s', (a) => { expect(() => webAddress(a)).toThrow() })
  it('looks at every hop', async () => {
    await expect(net.get('http://good.test/file')).rejects.toThrow('Only pages')
    await expect(net.get('http://good.test/circle')).rejects.toThrow('circles')
    expect((await net.get('http://good.test/next')).address).toBe('http://good.test/fine')
  })
  it('checks a name again each time', async () => {
    flips = 0
    expect((await net.get('http://flip.test/')).status).toBe(200)
    await expect(net.get('http://flip.test/')).rejects.toThrow('home network')
  })
})

describe('what comes back', () => {
  it('tells nothing about the user', async () => {
    seen = []
    await net.get('http://good.test/next'); await net.get('http://good.test/')
    for (const s of seen) expect(Object.keys(s.headers).sort()).toEqual(['accept', 'accept-encoding', 'accept-language', 'connection', 'host', 'user-agent'])
    expect(seen[0]!.headers['user-agent']).toBe('LocalAssistant/0.1')
  })
  it('stops at the limit, also for what is packed', async () => {
    const got = await net.get('http://good.test/bomb', { most: 1_000_000 })
    expect([got.data.length, got.cut]).toEqual([1_000_000, true])
    await expect(net.get('http://good.test/bomb', { most: 1_000_000, whole: true })).rejects.toThrow('too large')
  })
  it('gives up in time, and stops when the user stops', async () => {
    await expect(net.get('http://good.test/slow', { ms: 150 })).rejects.toThrow('too long')
    const stop = new AbortController(); setTimeout(() => stop.abort(), 50)
    await expect(net.get('http://good.test/slow', { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
  it('says it in one sentence when the answer is broken', async () => { await expect(net.get('http://good.test/broken')).rejects.toThrow('could not be reached') })
  it('reads old letters', async () => {
    const got = await net.get('http://good.test/')
    expect(decode(got.data, got.charset)).toBe('café')
    expect(decode(Buffer.from('<meta charset="iso-8859-1">\xe9', 'latin1'), null)).toContain('é')
    expect(decode(Buffer.from('é'), 'made-up')).toBe('é')
  })
})
