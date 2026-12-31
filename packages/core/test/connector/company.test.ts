import { createHash, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:https'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { Door } from '../../../server/src/door.ts'
import type { Backend } from '../../../server/src/engine.ts'
import { People } from '../../../server/src/people.ts'
import { settings } from '../../../server/src/settings.ts'
import { Usage } from '../../../server/src/usage.ts'
import { Connector } from '../../src/connector/connector.ts'
import { makeCertificate, makeKey } from '../../src/phone/certificate.ts'

const HOST = '127.0.0.1'
const FIRST = 'A'.repeat(20)
const SECOND = 'B'.repeat(20)
const OLD = 'C'.repeat(20)
const KEY = '1'.repeat(64)
const NEXT_KEY = '2'.repeat(64)
const DELTA = 'data: {"choices":[{"delta":{"content":"Hello"},"finish_reason":null}]}\n\n'
const DONE = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'

function line(address: string, code: string, cert: string): string {
  const publicKey = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })
  return `peruere-join:${address}#${code}#${createHash('sha256').update(publicKey).digest('hex')}`
}

async function listen(server: Server): Promise<string> {
  const listening = once(server, 'listening')
  server.listen(0, HOST)
  await listening
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a TCP address.')
  return `https://${HOST}:${address.port}`
}

const close = (server: Server): Promise<void> => new Promise((resolve, reject) => {
  server.close((error) => { if (error) reject(error); else resolve() })
})

function fixture() {
  const folder = mkdtempSync(join(tmpdir(), 'company-connector-'))
  const db = new DatabaseSync(':memory:')
  const app = new Connector({ db, folder, onChange: () => {}, budget: () => 0, idleMinutes: () => 10 })
  return { app, db, folder, close: () => { db.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) } }
}

function ask(app: Connector, onDelta: Parameters<Connector['chat']>[3] = () => {}, bot = false) {
  return app.chat({ modelId: '@company/madeup', contextTokens: 8192, sessionId: 'company test' }, [{ role: 'user', content: 'Hello' }], 'off', onDelta, AbortSignal.timeout(10_000), { bot })
}

it('joins only the named peer, keeps settings, and handles renewal, waits and revoked keys', async () => {
  const own = fixture(), key = makeKey(), cert = makeCertificate(HOST, 'Test company', key)
  const used = new Set<string>()
  const requests: { path: string | undefined; bot: string | string[] | undefined; authorization: string | undefined }[] = []
  let device: unknown, revoked = false, currentKey = KEY
  const server = createServer({ key, cert }, (req, res) => {
    requests.push({ path: req.url, bot: req.headers['x-peruere-by'], authorization: req.headers.authorization })
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    if (req.url === '/join') {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        const input = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { code: string; device: unknown }
        device = input.device
        if (input.code === OLD) { json(410, {}); return }
        if (used.has(input.code)) { json(403, {}); return }
        used.add(input.code)
        currentKey = input.code === FIRST ? KEY : NEXT_KEY
        json(200, { key: currentKey })
      })
      return
    }
    req.resume()
    if (revoked || req.headers.authorization !== `Bearer ${currentKey}`) { json(401, {}); return }
    if (req.url === '/v1/models') { json(200, { data: [{ id: 'madeup' }] }); return }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(': waiting 2\n\n: waiting 1\n\n' + DELTA + ': waiting 9\n\n' + DONE)
  })
  const address = await listen(server)
  try {
    const invite = line(address, FIRST, cert)
    await expect(own.app.join('not an invitation')).rejects.toThrow('This is not a line')
    await expect(own.app.join(invite.replace(/[a-f0-9]{64}$/, '0'.repeat(64)))).rejects.toThrow("This isn't the server your company named.")
    expect(requests).toEqual([])
    await expect(own.app.join(line(address, OLD, cert))).rejects.toThrow('too old')
    const joined = await own.app.join(invite)
    expect(device).toBe(hostname())
    expect(joined.connections).toMatchObject([{ id: 'company', kind: 'company', hasKey: true, free: true }])
    expect(joined.models).toMatchObject([{ id: '@company/madeup', price: { input: 0, output: 0 } }])
    expect(JSON.stringify(joined)).not.toContain(KEY)
    await expect(own.app.join(invite)).rejects.toThrow('already been used')

    await own.app.update({ id: 'company', name: 'Work models' })
    await own.app.choose({ modelId: '@company/madeup', contextMax: 16384 })
    const rejoined = await own.app.join(line(address, SECOND, cert))
    expect(rejoined.connections).toMatchObject([{ id: 'company', name: 'Work models' }])
    expect(rejoined.models).toMatchObject([{ id: '@company/madeup', contextMax: 16384 }])

    const deltas: unknown[] = []
    expect((await ask(own.app, (delta) => deltas.push(delta))).text).toBe('Hello')
    expect(deltas).toEqual([{ before: 2 }, { before: 1 }, { text: 'Hello', thinking: undefined }])
    expect(requests.at(-1)).toMatchObject({ authorization: `Bearer ${NEXT_KEY}`, bot: undefined })

    const renewed = makeCertificate(HOST, 'Test company renewed', key)
    server.setSecureContext({ key, cert: renewed })
    const beforeRenewal = requests.length
    expect((await ask(own.app, undefined, true)).text).toBe('Hello')
    expect(requests).toHaveLength(beforeRenewal + 1)
    expect(requests.at(-1)?.bot).toBe('bot')
    const saved = () => JSON.parse((own.db.prepare('SELECT value FROM connections').get() as { value: string }).value) as { cert: string; key: string }
    expect(new X509Certificate(saved().cert).fingerprint256).toBe(new X509Certificate(renewed).fingerprint256)
    expect(saved().key).not.toContain(NEXT_KEY)

    const differentKey = makeKey()
    server.setSecureContext({ key: differentKey, cert: makeCertificate(HOST, 'Different server', differentKey) })
    const beforeChange = requests.length
    await expect(ask(own.app)).rejects.toThrow("The company's server shows another certificate than when you joined.")
    expect(requests).toHaveLength(beforeChange)

    server.setSecureContext({ key, cert: renewed })
    revoked = true
    await expect(ask(own.app)).rejects.toThrow("Your company took this computer's key back. Ask them for a new line to join.")
    expect(own.app.remove('company').connections).toEqual([])
    expect(own.db.prepare('SELECT value FROM connections').get()).toBeUndefined()
  } finally { await close(server); own.close() }
})

it('joins the real company door and gets an answer from its engine', async () => {
  const own = fixture(), key = makeKey(), cert = makeCertificate(HOST, 'Test company', key)
  const people = new People(join(own.folder, 'people.json'))
  const usage = new Usage(join(own.folder, 'usage.sqlite'))
  const config = settings({
    listen: { host: HOST, port: 8443 }, names: [HOST],
    engine: { kind: 'other', address: 'http://127.0.0.1:8080' },
    perPerson: { atOnce: 1, waiting: 1 }, longest: { tokens: 16, minutes: 1 },
  })
  let sent: unknown
  const backend: Backend = {
    async probe() { return { slots: 1, models: ['madeup'] } },
    async chat(payload) {
      sent = payload.messages
      return new Response(DELTA + DONE, { headers: { 'content-type': 'text/event-stream' } })
    },
  }
  const server = createServer({ key, cert })
  const address = await listen(server)
  const door = new Door(config, address, backend, people, usage, () => {})
  server.on('request', (req, res) => { void door.handle(req, res) })
  try {
    await door.check()
    const invite = line(address, people.invite('Tester'), cert)
    expect((await own.app.join(invite)).models.map((model) => model.name)).toEqual(['madeup'])
    expect((await ask(own.app)).text).toBe('Hello')
    expect(sent).toEqual([{ role: 'user', content: 'Hello' }])
  } finally { door.stop(); await close(server); usage.close(); own.close() }
})
