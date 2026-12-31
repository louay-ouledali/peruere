import { createHash, X509Certificate } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:https'
import { connect } from 'node:tls'
import { connect as plainLine, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WebSocket } from 'ws'
import type { Message, PhoneStatus, ServerFrame } from '@app/shared'
import { Engine } from '../../src/engine/engine.ts'
import { makeCertificate, makeKey, stillGood } from '../../src/phone/certificate.ts'
import { homes, near, type Home } from '../../src/phone/home.ts'
import { Pairing } from '../../src/phone/pairing.ts'
import { pinOf, type AppKeys } from '../../src/phone/proof.ts'
import { standIn } from './stand-in.ts'
import { PROTOCOL } from '../../src/server/protocol.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { dayWords } from '../../src/util/text.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs'), HERE: Home = { address: '127.0.0.1', name: 'Test', netmask: '255.0.0.0' }
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }

const KEYS: AppKeys = { phone: 'a', owner: 'b' }
describe('parts', () => {
  it('makes a certificate for one address that can only be a server', () => {
    const now = Date.now(), pem = makeCertificate('192.168.1.20', 'Local AI app', makeKey(), now), c = new X509Certificate(pem)
    expect(c.checkIP('192.168.1.20')).toBe('192.168.1.20'); expect(c.checkIP('192.168.1.21')).toBeUndefined()
    expect(c.ca).toBe(false); expect(c.verify(c.publicKey)).toBe(true); expect(c.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1']); expect(c.subject).toBe('CN=Local AI app')
    expect(stillGood(pem, '192.168.1.20', now)).toBe(true); expect(stillGood(pem, '192.168.1.21', now)).toBe(false); expect(stillGood(pem, '192.168.1.20', now + 780 * 86_400_000)).toBe(false); expect(stillGood('x', '192.168.1.20')).toBe(false)
  })
  it('offers home addresses only, real connections first', () => {
    const a = (address: string, more = {}): never => ({ address, netmask: '255.255.255.0', family: 'IPv4', internal: false, ...more }) as never
    expect(homes({ 'vEthernet (WSL)': [a('172.20.0.1')], 'Wi-Fi': [a('fe80::1', { family: 'IPv6' }), a('192.168.1.20')], Mobile: [a('100.70.1.2'), a('84.12.3.4')], lo: [a('127.0.0.1', { internal: true })], Other: [a('172.32.0.1'), a('169.254.1.1')] }).map((h) => h.address)).toEqual(['192.168.1.20', '172.20.0.1'])
  })
  it('knows its neighbours', () => {
    const home = { address: '192.168.1.20', netmask: '255.255.255.0' }
    expect(near(home, '192.168.1.77')).toBe(true); expect(near(home, '::ffff:192.168.1.77')).toBe(true)
    for (const far of ['192.168.2.77', '10.0.0.1', '8.8.8.8', '::1', undefined, '']) expect(near(home, far), far).toBe(false)
    expect(near({ address: '10.1.2.3', netmask: '255.255.254.0' }, '10.1.3.3')).toBe(true)
  })
  it('lets a code work once, for five minutes and five tries', () => {
    let now = 1e12
    const p = new Pairing(() => {}, () => now)
    expect(() => p.knock('ABCD-EFGH', 'x', KEYS)).toThrow(/no longer works/)
    p.begin()
    const { code } = p.code!
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
    for (let i = 0; i < 4; i++) expect(() => p.knock('AAAA-AAAA', 'x', KEYS)).toThrow(/not right/)
    expect(() => p.knock('', 'x', KEYS)).toThrow(/Too many/); expect(() => p.knock(code, 'x', KEYS)).toThrow(/no longer works/)
    p.begin(); const second = p.code!.code; now += 5 * 60_000
    expect(p.code).toBeNull(); expect(() => p.knock(second, 'x', KEYS)).toThrow(/no longer works/)
    p.begin(); const { token } = p.knock(` ${p.code!.code.toLowerCase().replace('-', ' ')} `, 'Phone', KEYS)
    expect(p.code).toBeNull(); expect(p.collect(token)).toBe('waiting'); expect(p.collect('0'.repeat(64))).toBe('no')
    p.decide(p.asking!.id, true)
    expect(p.collect(token)).toEqual({ name: 'Phone', keys: KEYS }); expect(p.collect(token)).toBe('no')
    p.begin(); const late = p.knock(p.code!.code, 'Phone', KEYS), { id } = p.asking!; now += 2 * 60_000
    expect(p.asking).toBeNull(); expect(() => p.decide(id, true)).toThrow(/no longer waiting/); expect(p.collect(late.token)).toBe('no')
  })
})

describe('the door', () => {
  let folder: string, service: Service, around: Home[], now: number, sockets: WebSocket[]
  const shelf = (): Shelf => ({
    catalog: () => CATALOG, models: () => [{ id: 'm1', specId: 'dense-4b', name: 'Small', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' }], addModels: async () => [], removeModel: async () => {},
    engineBuilds: () => [], bestEngine: () => null, engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  })
  const start = (): Service => new Service({ folder, version: '0', shelf: shelf(), readHardware: async () => LAPTOP, engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })), phones: { homes: () => around, port: 0, now: () => now, watchMs: 20 } })
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'phone-'))
    writeFileSync(join(folder, 'engine.exe'), '')
    around = [HERE]; now = Date.now(); sockets = []; delete process.env.FAKE_WORDS; service = start()
  })
  afterEach(async () => { for (const s of sockets) s.terminate(); await service.close().catch(() => {}); delete process.env.FAKE_WORDS; rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

  const { at, call, knock, pair, line } = standIn(() => service, () => sockets)
  const ID = (n: number): string => `message-number-${n}`
  const texts = (id: string): string[] => service.sessions.messages(id).filter((m) => m.role === 'user').map((m) => m.text)
  const idle = (id: string): Promise<void> => expect.poll(() => service.sessions.get(id).state, { timeout: 8_000 }).toBe('idle')

  describe('a reminder', () => {
    const news = (says?: string): never => ({ id: 's1', title: 'Water the plants', run: { at: new Date().toISOString(), state: 'done' }, ...(says ? { says } : {}) }) as never
    const heard = (l: { news: { topic: string; data: unknown }[] }): (string | undefined)[] => l.news.filter((n) => n.topic === 'schedule.news').map((n) => (n.data as { says?: string }).says)
    const soon = (): Promise<unknown> => new Promise((ok) => setTimeout(ok, 150))
    const paired = async (): Promise<Awaited<ReturnType<typeof pair>>> => { await service.ready; await service.phones.open('127.0.0.1'); return pair() }
    const gone = async (l: { ws: WebSocket }): Promise<void> => { l.ws.close(); for (let i = 0; i < 200 && service.phones.status().phones[0]!.here; i++) await new Promise((ok) => setTimeout(ok, 10)) }

    it('reaches a connected phone at once, and nothing else of what schedules say', async () => {
      const p = await paired(), l = await line(p); service.push('schedule.news', news('Water them')); service.push('schedule.news', news()); await soon()
      expect(heard(l)).toEqual(['Water them'])
      await gone(l); const again = await line(p); await soon(); expect(heard(again)).toEqual([])
    })
    it('waits for a phone that is away, and comes once', async () => {
      const p = await paired(); service.push('schedule.news', news('Water them')); service.push('schedule.news', news()); now += 23 * 3_600_000
      const l = await line(p); await soon(); expect(heard(l)).toEqual(['Water them'])
      await gone(l); const again = await line(p); await soon(); expect(heard(again)).toEqual([])
    })
    it('keeps nothing older than a day for a phone that never comes back', async () => {
      await paired(); service.push('schedule.news', news('Old')); now += 25 * 3_600_000; service.push('schedule.news', news('New'))
      expect((service.log.db.prepare('SELECT json FROM phone_reminders').all() as { json: string }[]).map((r) => (JSON.parse(r.json) as { says: string }).says)).toEqual(['New'])
    })
    it('says nothing any more after a day', async () => {
      const p = await paired(); service.push('schedule.news', news('Water them')); now += 25 * 3_600_000
      const l = await line(p); await soon(); expect(heard(l)).toEqual([])
    })
  })

  it('refuses a schedule that runs a command, even with the owner\'s yes', async () => {
    await service.ready; await service.phones.open('127.0.0.1'); const l = await line(await pair())
    const input = { title: 'T', task: 'x', when: { kind: 'days', every: 1, start: '2027-01-01', times: ['08:00'] }, kind: 'chat', folder: null, modelId: 'm1', effort: 'off', permission: 'read-only', web: false, into: 'new', missed: 'run' }
    const out = mkdtempSync(join(tmpdir(), 'phone-check-')), check = { kind: 'check', command: 'echo 1', folder: out, every: 5 }
    await expect(l.owner('schedules.add', { ...input, begins: check })).rejects.toThrow('only be set up and changed at the computer')
    const there = service.schedules.add({ ...input, begins: check } as never)
    for (const change of [{ on: true }, { task: 'y' }, { on: false, task: 'y' }, { begins: null }]) await expect(l.owner('schedules.change', { id: there.id, ...change })).rejects.toThrow('only be set up and changed at the computer')
    await l.ask('schedules.change', { id: there.id, on: false }); expect(service.schedules.list()[0]!.on).toBe(false)
    const plain = service.schedules.add(input as never)
    await expect(l.owner('schedules.change', { id: plain.id, begins: check })).rejects.toThrow('only be set up and changed at the computer')
    await expect(l.owner('schedules.add', { ...input, also: [check] })).rejects.toThrow('only be set up and changed at the computer')
    await expect(l.owner('schedules.change', { id: plain.id, also: [check] })).rejects.toThrow('only be set up and changed at the computer')
    const hidden = service.schedules.add({ ...input, also: [check] } as never)
    await expect(l.owner('schedules.change', { id: hidden.id, also: [] })).rejects.toThrow('only be set up and changed at the computer')
    rmSync(out, { recursive: true, force: true })
  })

  it('does not say yes to a card that sets up a command', async () => {
    await service.ready; await service.phones.open('127.0.0.1'); const l = await line(await pair())
    const out = mkdtempSync(join(tmpdir(), 'phone-card-'))
    const s = await service.handlers['sessions.create']({ kind: 'work', folder: out, modelId: 'm1' })
    await service.handlers['chat.send']({ sessionId: s.id, text: `do ${JSON.stringify([[['set_schedule', { title: 'W', task: 'x', wake_on: 'check', command: 'echo 1' }]], 'Done.'])}` })
    await expect.poll(() => service.sessions.get(s.id).state, { timeout: 8_000 }).toBe('needs-you')
    const callId = service.sessions.messages(s.id).at(-1)!.steps![0]!.calls[0]!.id
    await expect(l.owner('tools.answer', { sessionId: s.id, callId, decision: 'once' })).rejects.toThrow('only be set up and changed at the computer')
    await l.owner('tools.answer', { sessionId: s.id, callId, decision: 'no' }); await idle(s.id); expect(service.schedules.list()).toEqual([])
    rmSync(out, { recursive: true, force: true })
  })

  it('is shut until the user opens it, and shuts at once', async () => {
    expect(service.phones.status()).toMatchObject({ on: false, open: false, link: null, phones: [], addresses: [{ address: '127.0.0.1', name: 'Test' }] })
    expect(() => service.phones.pair()).toThrow(/Turn on/)
    await expect(service.phones.open('10.9.9.9')).rejects.toThrow(/doesn't have this address/)
    const s = await service.phones.open('127.0.0.1')
    expect(s).toMatchObject({ on: true, open: true, why: null }); expect(s.link).toMatch(/^https:\/\/127\.0\.0\.1:\d+\/$/)
    const l = await line(await pair()), { port } = at()
    const cut = new Promise((r) => l.ws.on('close', r))
    await service.phones.close(); await cut
    expect(service.phones.status()).toMatchObject({ on: false, open: false, link: null })
    await expect(new Promise((ok, no) => { connect({ host: '127.0.0.1', port: Number(port), rejectUnauthorized: false }, () => ok(1)).on('error', no) })).rejects.toThrow(/ECONNREFUSED/)
  })
  it('shuts at once although somebody keeps a line open and says nothing', async () => {
    await service.phones.open('127.0.0.1')
    const silent = plainLine(Number(at().port), '127.0.0.1').on('error', () => {})
    await new Promise((r) => silent.on('connect', r)); await new Promise((r) => setTimeout(r, 50))
    const gone = new Promise((r) => silent.on('close', r)), from = Date.now()
    await service.phones.close(); await gone
    expect(Date.now() - from).toBeLessThan(1_000)
  })
  it('talks only over the newest TLS, with the key the code carries', async () => {
    const { pin } = await service.phones.open('127.0.0.1')
    const seen = await new Promise<{ print: string; protocol: string | null }>((ok, no) => { const s = connect({ host: '127.0.0.1', port: Number(at().port), rejectUnauthorized: false }, () => { ok({ print: pinOf(new X509Certificate(s.getPeerCertificate().raw).toString()), protocol: s.getProtocol() }); s.destroy() }); s.on('error', no) })
    expect(seen).toEqual({ print: pin, protocol: 'TLSv1.3' })
    await expect(new Promise((ok, no) => { connect({ host: '127.0.0.1', port: Number(at().port), rejectUnauthorized: false, maxVersion: 'TLSv1.2' }, () => ok(1)).on('error', no) })).rejects.toThrow()
  })
  it('gives a stranger nothing, not even a page', async () => {
    await service.phones.open('127.0.0.1')
    for (const p of ['/', '/index.html', '/phone.html', '/assets/', '/app', '/me', '/worker.js', '/../app.db', '/%2e%2e/app.db', '//etc/passwd', '/constructor']) { const r = await call(p); expect([r.status, r.text], p).toEqual([404, '']); expect(r.headers['set-cookie']).toBeUndefined() }
    expect((await call('/', { method: 'DELETE' })).status).toBe(404); expect((await call('/pair', { method: 'PUT', body: {} })).status).toBe(404); expect((await call('/other', { body: {} })).status).toBe(404)
    // The way of the old page is gone, whatever it brings along.
    const p = await pair()
    for (const path of ['/', '/app/', '/app?x', '/other']) await expect(line(p, { path }), path).rejects.toThrow(/403/)
    await expect(line(p, { path: '/', headers: { cookie: '__Host-phone=x.y', origin: at().origin } })).rejects.toThrow(/403/); await expect(line(p, { headers: { cookie: 'a=b' } })).rejects.toThrow(/403/)
  })
  it('refuses foreign names, web pages and machines of other networks', async () => {
    await service.phones.open('127.0.0.1')
    const p = await pair()
    for (const host of ['evil.example', 'localhost', `127.0.0.1:1`]) expect((await call('/', { headers: { host } })).status, host).toBe(403)
    for (const origin of ['https://evil.example', 'null', at().origin]) await expect(line(p, { headers: { origin } }), origin).rejects.toThrow(/403/)
    await expect(line(p, { headers: { host: 'evil.example' } })).rejects.toThrow(/403/)
    service.phones.pair(); const body = knock(service.phones.status().pairing!.code)
    for (const headers of [{ origin: 'https://evil.example' }, { origin: at().origin }, { cookie: 'a=b' }, { 'content-type': 'text/plain' }]) expect((await call('/pair', { body, headers: headers as unknown as Record<string, string> })).status, JSON.stringify(headers)).toBe(403)
    expect(service.phones.status().pairing).not.toBeNull()
    await service.phones.close(); around = [{ ...HERE, netmask: '255.255.255.255' }]; await service.phones.open('127.0.0.1')
    expect((await call('/')).status).toBe(404)
    await expect(call('/', { from: '127.0.0.2' })).rejects.toThrow()
  })
  it('opens a session with a lot of output without cutting the line', async () => {
    await service.phones.open('127.0.0.1')
    const s = service.sessions.create({ kind: 'work', folder, modelId: 'm1' }), long = 'a line of output\n'.repeat(3_600), log = service.log
    const stats = { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
    log.db.exec('BEGIN')
    log.append(s.id, { type: 'message.user', messageId: 'u', text: 'Test everything', from: 'window' }); log.append(s.id, { type: 'answer.started', messageId: 'a', modelId: 'm1', effort: 'low' })
    const step = (id: string, tool: string, input: unknown, ends: boolean): void => {
      log.append(s.id, { type: 'answer.step', messageId: 'a', text: '', thinking: 'hm', calls: [{ callId: id, tool, input: JSON.stringify(input) }], stats })
      log.append(s.id, { type: 'tool.asked', callId: id, messageId: 'a', tool, input, risk: 'risky', summary: tool, ...(ends ? {} : { needsYou: true }) })
      if (ends) log.append(s.id, { type: 'tool.done', callId: id, ok: true, output: long })
    }
    for (let i = 0; i < 400; i++) step(`c${i}`, 'run_command', { command: 'npm test' }, true)
    step('open', 'write_file', { path: 'a.txt', text: long }, false)
    log.db.exec('COMMIT')
    const l = await line(await pair()), cut = new Promise((_, no) => l.ws.on('close', () => no(new Error('The line was cut.')))); cut.catch(() => {})
    const asked = l.ask('sessions.messages', { id: s.id })
    for (let i = 0; i < 50; i++) service.push('meter', service.meter())
    const calls = ((await Promise.race([asked, cut])) as Message[])[1]!.steps!.flatMap((x) => x.calls)
    expect(calls).toHaveLength(401); expect(JSON.stringify(calls).length).toBeLessThan(4e6)
    // The newest ones keep more. What waits for a yes is there to the last letter.
    expect(calls[399]!.output.length).toBeGreaterThan(3_000); expect(calls[399]!.output).toMatch(/The rest is on your computer\.\)$/); expect(calls[0]!.output.length).toBeLessThan(400)
    expect(calls[400]).toMatchObject({ id: 'open', state: 'asking', input: { path: 'a.txt', text: long } })
    expect(await l.ask('sessions.list')).toHaveLength(1)
    // On the computer nothing is missing.
    expect(service.sessions.messages(s.id)[1]!.steps![0]!.calls[0]!.output).toBe(long)
  }, 30_000)
  it('ends the code after wrong tries, and lets nobody in without a yes here', async () => {
    await service.phones.open('127.0.0.1')
    service.phones.pair(); const { code } = service.phones.status().pairing!
    for (const bad of ['{', '"x"', { code }, { code, name: 'x' }, { ...knock(code), name: '' }, { ...knock(code), name: 'a\u202eb' }, { ...knock(code), name: 'x'.repeat(61) }, { ...knock(code), more: 1 }, `{"code":"${'x'.repeat(9_000)}"}`]) expect((await call('/pair', { body: bad })).status).toBe(400)
    for (let i = 0; i < 5; i++) expect((await call('/pair', { body: knock('WRNG-CDEF') })).status).toBe(400)
    expect((await call('/pair', { body: knock(code) })).text).toContain('no longer works')
    service.phones.pair()
    const { token } = JSON.parse((await call('/pair', { body: knock(service.phones.status().pairing!.code, 'Stranger') })).text) as { token: string }
    const { id } = service.phones.status().asking!
    service.phones.admit(id, false)
    expect((await call('/pair/wait', { body: { token } })).text).toBe('{"state":"no"}')
    expect(() => service.phones.admit(id, true)).toThrow(); expect(service.phones.status().phones).toEqual([])
  })
  it('tells phones apart, keeps no key of its own readable, and forgets a removed or unused phone', async () => {
    await service.phones.open('127.0.0.1')
    const one = await pair('One'), two = await pair('Two')
    for (const f of readdirSync(folder).filter((f) => f.startsWith('app.db'))) expect(readFileSync(join(folder, f)).includes('PRIVATE KEY')).toBe(false)
    const l = await line(one), other = await line(two)
    expect(service.phones.status().phones.map((p) => [p.name, p.here])).toEqual([['One', true], ['Two', true]])
    const cut = new Promise((r) => l.ws.on('close', r))
    service.phones.remove(one.id); await cut
    await expect(line(one)).rejects.toThrow('4003'); expect(await other.ask('sessions.list')).toEqual([])
    other.ws.terminate(); await expect.poll(() => service.phones.status().phones[0]!.here).toBe(false)
    now += 91 * 86_400_000
    await expect(line(two)).rejects.toThrow('4003'); expect(service.phones.status().phones).toEqual([])
  })
  it('forgets phones that came through the page in a browser', async () => {
    service.log.db.prepare("INSERT INTO phones (id, name, digest, since, seen) VALUES ('old', 'Browser', x'00', ?, ?)").run(new Date(now).toISOString(), new Date(now).toISOString())
    await service.close(); service = start(); await service.ready
    expect(service.phones.status().phones).toEqual([])
  })
  it('lets a phone read, write and answer, and tells it nothing about the door', async () => {
    await service.phones.open('127.0.0.1')
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' }), l = await line(await pair())
    for (const m of ['chat.send', 'phones.status', 'phones.pair', 'phones.admit', 'phones.open', 'constructor', '__proto__', 'pocket.places', 'pocket.choose']) await expect(l.ask(m, {}), m).rejects.toThrow('Unknown request.')
    await expect(l.ask('tools.answer', { sessionId: s.id, callId: 'c', decision: 'maybe' })).rejects.toThrow(/not valid/)
    await expect(l.ask('tools.answer', { sessionId: s.id, callId: 'c', decision: 'no' })).rejects.toThrow(/no longer open/)
    await expect(l.ask('pocket.send', { id: 'short', sessionId: s.id, text: 'x' })).rejects.toThrow(/not valid/)
    await expect(l.ask('pocket.send', { id: ID(1), sessionId: 'gone', text: 'x' })).rejects.toThrow()
    service.push('terminal.output', { id: 't', data: 'secret' }); service.push('phones', service.phones.status()); service.push('profiles', service.profiles.view()); service.push('better', service.workshop.state())
    await l.ask('pocket.send', { id: ID(1), sessionId: s.id, text: 'Hello from the sofa' })
    await expect.poll(() => service.sessions.messages(s.id).at(-1)?.text, { timeout: 10_000 }).toContain(`You said: (Today is ${dayWords(new Date())}.)\nHello from the sofa`); await idle(s.id)
    expect(service.sessions.messages(s.id)[0]!.text).toBe('Hello from the sofa')
    expect(service.log.ofSession(s.id).find((e) => e.type === 'message.user')).toMatchObject({ from: 'phone' })
    expect(await l.ask('sessions.messages', { id: s.id })).toHaveLength(2)
    const topics = new Set(l.news.map((n) => n.topic))
    for (const t of ['answer.delta', 'profiles', 'better']) expect(topics.has(t), t).toBe(true); for (const t of ['terminal.output', 'phones']) expect(topics.has(t), t).toBe(false)
    const closed = new Promise((r) => l.ws.on('close', r)); await l.ask('pocket.leave'); await closed
    expect(service.phones.status().phones).toEqual([])
  })
  it('starts sessions without a finger only where the user worked before, with the level that place had', async () => {
    await service.phones.open('127.0.0.1')
    const top = mkdtempSync(join(tmpdir(), 'work-')), work = join(top, 'my work'); mkdirSync(work)
    const old = service.sessions.create({ kind: 'work', folder: work, modelId: 'm1' }); service.sessions.update(old.id, { permission: 'free-in-folder' })
    await new Promise((r) => setTimeout(r, 5))
    const newer = service.sessions.create({ kind: 'work', folder: work, modelId: 'm1' }); service.sessions.update(newer.id, { permission: 'read-only' })
    const l = await line(await pair())
    // Naming an older, freer session of the same folder doesn't bring its level back.
    const { id } = await l.ask('pocket.new', { from: old.id }) as { id: string }
    expect(service.sessions.get(id)).toMatchObject({ kind: 'work', folder: work, permission: 'read-only' })
    const chat = await l.ask('pocket.new', { from: null }) as { id: string }; expect(service.sessions.get(chat.id).kind).toBe('chat')
    for (const bad of [{ from: chat.id }, { from: 'gone' }, { from: null, folder: 'C:/' }, { from: old.id, permission: 'free-in-folder' }, {}]) await expect(l.ask('pocket.new', bad), JSON.stringify(bad)).rejects.toThrow()
    rmSync(top, { recursive: true, force: true })
  })
  it('sends pictures and documents both ways, and never touches the folders of the computer', async () => {
    await service.phones.open('127.0.0.1')
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' }), l = await line(await pair()), data = Buffer.from('The phone says hello. '.repeat(20_000)), PIECE = 256 * 1_024
    const { id } = await l.ask('files.begin', { sessionId: s.id, name: 'note.txt', bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }) as { id: string }
    for (let at = 0; at < data.length; at += PIECE) await l.ask('files.piece', { id, at, data: data.subarray(at, at + PIECE).toString('base64') })
    expect(await l.ask('files.end', { id })).toMatchObject({ name: 'note.txt', kind: 'text' })
    const m = { id: ID(1), sessionId: s.id, text: '', files: [id] }
    await l.ask('pocket.send', m); await l.ask('pocket.send', m)
    await expect.poll(() => service.sessions.messages(s.id).filter((x) => x.role === 'user').length, { timeout: 8_000 }).toBe(1); await idle(s.id)
    expect(service.sessions.messages(s.id)[0]!.files).toMatchObject([{ id, name: 'note.txt' }])
    await expect(l.ask('pocket.send', { id: ID(2), sessionId: s.id, text: ' ' })).rejects.toThrow()
    await expect(l.ask('pocket.send', { id: ID(3), sessionId: s.id, text: 'x', files: [id] })).rejects.toThrow(/can't be sent/)
    for (const [method, more] of [['files.save', { path: join(folder, 'x.txt') }], ['files.open', {}], ['files.offer', {}]] as const) await expect(l.ask(method, { id, ...more }), method).rejects.toThrow()
    // From the computer to the phone.
    service.files.offer(id, true)
    await expect.poll(() => l.news.filter((n) => n.topic === 'offers').at(-1)?.data).toMatchObject([{ sessionId: s.id, file: { id } }])
    expect(await l.ask('pocket.offers')).toMatchObject([{ file: { id } }])
    expect(await l.ask('files.read', { id, at: 0 })).toMatchObject({ bytes: data.length })
    await l.ask('pocket.took', { id }); expect(await l.ask('pocket.offers')).toEqual([])
  })
  it('takes a message once, keeps the order, and waits for the answer before', async () => {
    await service.phones.open('127.0.0.1')
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' }), l = await line(await pair())
    await l.ask('pocket.send', { id: ID(1), sessionId: s.id, text: 'First' })
    await l.ask('pocket.send', { id: ID(2), sessionId: s.id, text: 'Second' }); await l.ask('pocket.send', { id: ID(3), sessionId: s.id, text: 'Third' })
    for (const i of [1, 2, 3, 3]) await l.ask('pocket.send', { id: ID(i), sessionId: s.id, text: 'again' })
    await expect.poll(() => texts(s.id), { timeout: 8_000 }).toEqual(['First', 'Second', 'Third']); await idle(s.id)
    expect(await l.ask('pocket.waiting')).toEqual([])
  })
  it('goes on after an answer the app gave at once', async () => {
    await service.phones.open('127.0.0.1')
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' }), l = await line(await pair())
    const all = ['What is 2 + 2?', 'What time is it?', 'What is 3 + 3?', 'Tell me a story']
    for (const [i, text] of all.entries()) await l.ask('pocket.send', { id: ID(i + 1), sessionId: s.id, text })
    await expect.poll(() => texts(s.id), { timeout: 8_000 }).toEqual(all); await idle(s.id)
    expect(await l.ask('pocket.waiting')).toEqual([])
  })
  it('holds what waits after a stop, until the user sends or removes it', async () => {
    process.env.FAKE_WORDS = '3000'
    await service.phones.open('127.0.0.1')
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' }), l = await line(await pair())
    await l.ask('pocket.send', { id: ID(1), sessionId: s.id, text: 'A long first' })
    await expect.poll(() => service.sessions.get(s.id).state).toBe('answering')
    await l.ask('pocket.send', { id: ID(2), sessionId: s.id, text: 'Second' }); await l.ask('pocket.send', { id: ID(3), sessionId: s.id, text: 'Third' })
    await l.ask('chat.stop', { sessionId: s.id }); await idle(s.id)
    expect(await l.ask('pocket.waiting')).toMatchObject([{ text: 'Second', held: 'The chat was stopped.' }, { text: 'Third', held: 'The chat was stopped.' }])
    await new Promise((r) => setTimeout(r, 150)); expect(texts(s.id)).toEqual(['A long first'])
    await l.ask('pocket.drop', { id: ID(2) }); await l.ask('pocket.go', { id: ID(3) })
    await expect.poll(() => texts(s.id)).toEqual(['A long first', 'Third'])
    await expect(l.ask('pocket.go', { id: ID(3) })).rejects.toThrow(/no longer waiting/)
  })
  it('says why a message can\'t go, and drops the messages of a removed phone or session', async () => {
    await service.phones.open('127.0.0.1')
    const s = service.sessions.create({ kind: 'chat', modelId: 'm1' }), l = await line(await pair())
    service.log.append(s.id, { type: 'session.settings', modelId: null })
    await l.ask('pocket.send', { id: ID(1), sessionId: s.id, text: 'x' })
    await expect.poll(() => service.phones.waiting()[0]?.held).toMatch(/Choose a model/)
    service.sessions.delete(s.id); expect(service.phones.waiting()).toEqual([])
    const t = service.sessions.create({ kind: 'chat' }); service.log.append(t.id, { type: 'session.settings', modelId: null })
    await l.ask('pocket.send', { id: ID(2), sessionId: t.id, text: 'x' }); await expect.poll(() => service.phones.waiting()).toHaveLength(1)
    service.phones.remove(service.phones.status().phones[0]!.id); expect(service.phones.waiting()).toEqual([])
  })
  it('is open again after a restart, with the same key and address, and never sends twice', async () => {
    const before = await service.phones.open('127.0.0.1'), p = await pair(), s = service.sessions.create({ kind: 'chat', modelId: 'm1' })
    await service.close(); service = start(); await service.ready
    expect(service.phones.status()).toMatchObject({ on: true, open: true, link: before.link, pin: before.pin })
    service.log.db.prepare("INSERT INTO phone_messages (id, phone, session, text, at, state) VALUES (?, 'p', ?, 'Half sent', '', 'going'), (?, 'p', ?, 'Still waits', '', 'waiting')").run(ID(8), s.id, ID(9), s.id)
    await service.close(); service = start(); await service.ready
    await expect.poll(() => texts(s.id)).toEqual(['Still waits']); await idle(s.id)
    expect(service.phones.waiting()).toMatchObject([{ text: 'Half sent', held: expect.stringContaining('Look in the chat') as string }])
    const again = await line(p); again.ws.terminate()
    await service.phones.close(); await service.close(); service = start(); await service.ready
    expect(service.phones.status()).toMatchObject({ on: false, open: false })
  })
  it('shuts in another network and opens again at home', async () => {
    await service.phones.open('127.0.0.1')
    around = [{ address: '10.1.1.1', name: 'Café', netmask: '255.0.0.0' }]
    await expect.poll(() => service.phones.status().open).toBe(false)
    expect(service.phones.status()).toMatchObject({ on: true, link: null, why: expect.stringContaining('not at 127.0.0.1') as string })
    around = [HERE]; await expect.poll(() => service.phones.status().open).toBe(true)
  })
  it('keeps the port paired phones know, and says so when it is taken', async () => {
    await service.phones.open('127.0.0.1'); await pair()
    const port = Number(at().port); await service.phones.close()
    const other = createServer(); await new Promise<void>((r) => { other.listen(port, '127.0.0.1', r) })
    await expect(service.phones.open('127.0.0.1')).rejects.toThrow(`Another program uses port ${port}`)
    expect(service.phones.status().on).toBe(false)
    service.phones.remove(service.phones.status().phones[0]!.id)
    expect((await service.phones.open('127.0.0.1')).link).not.toContain(`:${port}/`)
    await new Promise((r) => other.close(r))
  })
})
