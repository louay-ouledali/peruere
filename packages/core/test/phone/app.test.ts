import { generateKeyPairSync, sign, X509Certificate, type KeyObject } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:https'
import { connect, type TLSSocket } from 'node:tls'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { by, makePair, standIn, type Line } from './stand-in.ts'
import { WebSocket } from 'ws'
import type { ServerFrame } from '@app/shared'
import { Engine } from '../../src/engine/engine.ts'
import { FOR_APP, needsOwner } from '../../src/phone/allowed.ts'
import type { Home } from '../../src/phone/home.ts'
import { holds, LINE, Numbers, PAIR, pinOf, PUBLIC, REQUEST } from '../../src/phone/proof.ts'
import { PROTOCOL } from '../../src/server/protocol.ts'
import { schemas } from '../../src/server/schemas.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { openTerminals } from '../../src/terminal/index.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs'), HERE: Home = { address: '127.0.0.1', name: 'Test', netmask: '255.0.0.0' }
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }

describe('what a phone may ask', () => {
  it('puts every request in a class, and one added later on the safe side', () => {
    const owner = Object.keys(FOR_APP).filter((m) => needsOwner(m, {})).sort()
    // Changing this list is a decision about safety. It must not happen by accident.
    // Changing the engine or starting a model for a try is like engines.add and engine.start. The two new lists are only read.
    expect(owner).toEqual([
      'accounts.back', 'accounts.exam', 'accounts.forget', 'asked.check', 'bots.add', 'bots.change', 'bots.copy', 'bots.remove', 'bots.turn', 'changes.redo', 'changes.undo', 'collections.drop', 'collections.remove', 'collections.save', 'connections.add', 'connections.choose', 'connections.join', 'connections.remove', 'connections.update', 'control.browser.choose', 'control.browser.forget', 'control.browser.open', 'control.resume',
      'did.back', 'downloads.cancel', 'downloads.pause', 'downloads.resume', 'downloads.start', 'draw.update', 'engine.carryOn', 'engine.measure', 'engine.start', 'engines.add', 'engines.back', 'engines.remove', 'engines.update', 'exam.start', 'folders.look', 'follow.go', 'follow.point.add', 'follow.point.remove', 'follow.remove', 'follow.source.add', 'follow.source.remove', 'github.login', 'groups.remove', 'groups.save', 'groups.wake', 'kept.clear', 'kept.data', 'learned.again', 'learned.forget', 'look.drop', 'look.plan', 'look.start', 'measure.start', 'models.add', 'models.remove', 'models.tryChat', 'news.remove', 'notes.remove', 'ollama.drop', 'ollama.get', 'permissions.forget',
      'phones.close', 'phones.remove', 'pocket.folders', 'profiles.back', 'profiles.copy', 'profiles.picture', 'profiles.remove', 'profiles.rename', 'profiles.use', 'programs.look', 'programs.turn', 'project.branch', 'project.fetch', 'project.finish', 'project.piece', 'project.return', 'project.revert', 'project.save', 'project.send', 'project.settle', 'project.take', 'project.unsettle', 'prompts.remove', 'prompts.save', 'rehearse.begin', 'rehearse.remove', 'rewrite.begin', 'rewrite.stop', 'schedules.add', 'schedules.change', 'schedules.remove', 'schedules.run', 'schedules.sheet', 'sessions.create', 'sessions.delete', 'settings.set', 'setup.details', 'setup.download', 'setup.finish', 'setup.get', 'setup.restart', 'setup.save', 'setup.voice.try', 'setup.wake', 'setup.wake.try', 'steer.back', 'talk.download', 'talk.pause', 'talk.remove', 'talk.set', 'team.agree', 'team.branch', 'team.finish', 'team.goOn', 'team.invite', 'team.join', 'team.leave', 'team.role', 'team.set', 'team.share', 'team.start', 'team.test', 'terminals.close', 'terminals.open', 'terminals.read', 'terminals.resize', 'terminals.write', 'tips.away', 'tips.next', 'trial.drop', 'trial.keep', 'trial.start',
      'voice.download', 'voice.pause', 'voice.remove', 'voice.set', 'web.empty', 'web.set', 'web.try',
    ])
    expect(needsOwner('something.new', {})).toBe(true)
    for (const m of ['cards.get', 'engines.races', 'work.get', 'work.change', 'project.checks', 'project.changes', 'project.change', 'project.proven', 'project.names', 'project.prompts', 'prompts.list', 'made.list', 'made.get', 'night.get', 'night.stop', 'sessions.mark', 'chats.paper', 'chats.translate', 'notes.list', 'notes.get', 'notes.write', 'notes.pin', 'notes.find', 'notes.past', 'notes.old', 'notes.restore', 'notes.back', 'notes.from', 'notes.file', 'notes.models', 'notes.help', 'notes.stop', 'notes.take', 'notes.leave', 'day.get', 'day.words', 'collections.list', 'collections.begin', 'collections.put', 'project.look', 'project.name', 'project.branches', 'project.history', 'project.commit', 'project.line', 'project.conflicts', 'project.todos', 'project.tests', 'project.remote']) { expect(FOR_APP[m]).toBeDefined(); expect(needsOwner(m, {})).toBe(false) }
    expect(Object.keys(schemas).filter((m) => !Object.hasOwn(FOR_APP, m)).sort()).toEqual(['both.ask', 'both.drop', 'both.get', 'both.offer', 'both.stop', 'both.take', 'bots.load', 'bots.save', 'bots.screen.forget', 'bots.screen.get', 'bots.screen.pause', 'bring.look', 'bring.take', 'cards.forget', 'cards.grade', 'cards.sections', 'cards.stop', 'cards.test', 'chat.send', 'chats.read', 'chats.take', 'chats.write', 'collections.add', 'control.browser.outside', 'copy.clear', 'copy.drop', 'copy.get', 'copy.left', 'copy.make', 'copy.offer', 'copy.take', 'day.add', 'day.place', 'day.remove', 'draw.cancel', 'draw.fetch', 'draw.get', 'draw.give', 'draw.lora', 'draw.lora.remove', 'draw.loras.find', 'draw.loras.get', 'draw.loras.look', 'draw.loras.open', 'draw.loras.page', 'draw.make', 'draw.model', 'draw.model.needs', 'draw.model.part', 'draw.model.remove', 'draw.model.wording', 'draw.models.look', 'draw.models.open', 'draw.models.page', 'draw.pause', 'draw.program.update', 'draw.remove', 'draw.say', 'draw.stop', 'engines.race', 'engines.told', 'files.hold', 'files.offer', 'files.open', 'files.save', 'kept.add', 'kept.list', 'kept.open', 'kept.remove', 'kept.rename', 'live.want', 'local.get', 'local.key', 'local.set', 'made.try', 'more.add', 'more.get', 'more.send', 'more.take', 'night.add', 'night.change', 'night.remove', 'night.start', 'phones.admit', 'phones.open', 'phones.pair', 'phones.pair.cancel', 'phones.status', 'plan.field', 'plan.gaps', 'plan.go', 'plan.helpers', 'plan.how', 'plan.insert', 'plan.save', 'plan.start', 'plan.task', 'plan.tick', 'profiles.read', 'profiles.save', 'project.find', 'project.folder', 'project.notes', 'project.offer', 'project.read', 'project.rename', 'project.replace', 'project.start', 'project.starts', 'project.uses', 'project.where', 'project.write', 'review.start', 'runs.answer', 'services.add', 'services.draft', 'services.keep', 'services.key', 'services.leave', 'services.pick', 'services.signIn', 'services.stop', 'services.test', 'shop.card.get', 'shop.card.open', 'side.tell', 'skills.list', 'skills.read', 'skills.set', 'talk.voices.add', 'talk.voices.delete', 'talk.voices.get', 'talk.voices.list', 'talk.voices.open', 'talk.voices.search', 'talk.voices.stop', 'talk.wait', 'talk.wait.end', 'talk.wait.sound', 'tries.end', 'tries.get', 'tries.go', 'tries.offer', 'tries.start', 'tries.stop', 'tries.take', 'wall.add', 'wall.remove', 'web.signIn', 'web.signIn.stop', 'whole.drop', 'whole.read', 'whole.take', 'whole.write', 'work.here', 'work.watch'])
  })
  it('looks at what is asked, not only at the name', () => {
    expect(needsOwner('tools.answer', { decision: 'no' })).toBe(false); expect(needsOwner('tools.answer', { decision: 'always' }, () => 'change')).toBe(true)
    expect(needsOwner('tools.answer', { decision: 'once' }, () => 'change')).toBe(false); expect(needsOwner('tools.answer', { decision: 'once' }, () => 'risky')).toBe(true); expect(needsOwner('tools.answer', { decision: 'once' })).toBe(true)
    expect(needsOwner('sessions.create', { kind: 'chat' })).toBe(false); expect(needsOwner('sessions.create', { kind: 'chat', folder: 'C:/' })).toBe(true); expect(needsOwner('sessions.create', { kind: 'code' })).toBe(true)
    expect(needsOwner('bots.turn', { id: 'a', on: false, mark: '' })).toBe(false); expect(needsOwner('bots.turn', { id: 'a', on: true, mark: '' })).toBe(true); expect(needsOwner('sessions.create', { kind: 'chat', botId: 'a' })).toBe(false); expect(needsOwner('sessions.create', { kind: 'work', botId: 'a' })).toBe(true)
    expect(needsOwner('memory.change', { id: 1, text: 'x' })).toBe(false); expect(needsOwner('memory.change', { id: 1, away: true })).toBe(true); for (const m of ['memory.list', 'memory.add', 'memory.keep', 'memory.forget', 'memory.back']) expect(needsOwner(m, {})).toBe(false)
    expect(needsOwner('sessions.update', { id: 'a', title: 'x', effort: 'low' })).toBe(false); expect(needsOwner('sessions.update', { id: 'a', title: 'x', permission: 'free-in-folder' })).toBe(true); expect(needsOwner('sessions.update', { id: 'a', planning: false })).toBe(true); expect(needsOwner('sessions.update', { id: 'a', folder: null })).toBe(true)
  })
})

describe('proofs', () => {
  it('takes only keys of the one agreed kind', () => {
    expect(PUBLIC.safeParse(makePair().open).success).toBe(true)
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1_024 }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
    for (const bad of [makePair('secp384r1').open, rsa, '', 'AAAA', 'x'.repeat(300)]) expect(PUBLIC.safeParse(bad).success).toBe(false)
  })
  it('never lets a signature for one thing pass for another', () => {
    const k = makePair(), text = REQUEST('p', 'n', 'settings.set', '{}'), s = by(k.secret, text)
    expect(holds(k.open, text, s)).toBe(true)
    for (const other of [LINE('p', 'n'), REQUEST('q', 'n', 'settings.set', '{}'), REQUEST('p', 'm', 'settings.set', '{}'), REQUEST('p', 'n', 'sessions.delete', '{}'), REQUEST('p', 'n', 'settings.set', '{} ')]) expect(holds(k.open, other, s)).toBe(false)
    expect(holds(makePair().open, text, s)).toBe(false); expect(holds(k.open, text, '')).toBe(false); expect(holds('AAAA', text, s)).toBe(false)
  })
  it('gives numbers that work once and for a minute', () => {
    let now = 1e12
    const n = new Numbers(() => now), a = n.make(), b = n.make()
    expect(n.use(a)).toBe(true); expect(n.use(a)).toBe(false); expect(n.use('x')).toBe(false)
    now += 60_000; expect(n.use(b)).toBe(false)
    const many = Array.from({ length: 20 }, () => n.make()); expect(many.filter((x) => n.use(x)).length).toBeLessThanOrEqual(8)
  })
})

describe('a stand-in phone', () => {
  let folder: string, service: Service, around: Home[], now: number, sockets: WebSocket[]
  const start = (): Service => new Service({
    folder, version: '0', terminals: openTerminals(), readHardware: async () => LAPTOP, engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })), phones: { homes: () => around, port: 0, now: () => now },
    shelf: {
      catalog: () => CATALOG, models: () => [{ id: 'm1', specId: 'dense-4b', name: 'Small', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' }], addModels: async () => [], removeModel: async () => {},
      engineBuilds: () => [], bestEngine: () => null, engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
      downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
    } satisfies Shelf,
  })
  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'app-phone-'))
    writeFileSync(join(folder, 'engine.exe'), ''); writeFileSync(join(folder, 'm.gguf'), '')
    around = [HERE]; now = Date.now(); sockets = []; service = start(); await service.phones.open('127.0.0.1')
  })
  afterEach(async () => { for (const s of sockets) s.terminate(); await service.close().catch(() => {}); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

  const { at, call, pair, line } = standIn(() => service, () => sockets), post = (path: string, body: unknown, headers?: Record<string, string>): ReturnType<typeof call> => call(path, { body, headers })

  it('gets in with keys of its own, and the computer keeps only their public halves', async () => {
    const p = await pair(), l = await line(p)
    expect(service.phones.status().phones).toMatchObject([{ id: p.id, name: 'My phone', here: true }])
    expect(await l.ask('sessions.list')).toEqual([]); expect(await l.ask('app.info')).toMatchObject({ version: '0' })
    const row = JSON.stringify(service.log.db.prepare('SELECT phone_key, owner_key FROM phones').get())
    expect(row).not.toContain(p.phone.export({ type: 'pkcs8', format: 'der' }).toString('base64').slice(60, 100))
  })
  it('trusts exactly this computer: the pin is the key of the certificate and stays when the certificate is new', async () => {
    const seen = await new Promise<TLSSocket>((ok, no) => { const s = connect({ host: '127.0.0.1', port: Number(at().port), rejectUnauthorized: false }, () => ok(s)); s.on('error', no) })
    const { pin } = service.phones.status()
    expect(pinOf(new X509Certificate(seen.getPeerCertificate().raw).toString())).toBe(pin); seen.destroy()
    const p = await pair(), print = (): Promise<string> => new Promise((ok, no) => { const c = connect({ host: '127.0.0.1', port: Number(at().port), rejectUnauthorized: false }, () => { ok(c.getPeerCertificate().fingerprint256); c.destroy() }); c.on('error', no) }), before = await print()
    now += 800 * 86_400_000 / 2 // Older than the certificate may get, and the phone is forgotten by then.
    await service.phones.close(); now += 800 * 86_400_000; await service.phones.open('127.0.0.1')
    expect(await print()).not.toBe(before); expect(service.phones.status().pin).toBe(p.pin)
  })
  it('refuses to pair with keys that are not shown to be held', async () => {
    service.phones.pair()
    const { pin, pairing } = service.phones.status(), code = pairing!.code, a = makePair(), b = makePair(), text = PAIR(pin!, code.replace('-', ''), { phone: a.open, owner: b.open }), good = { phone: a.open, owner: b.open, byPhone: by(a.secret, text), byOwner: by(b.secret, text) }
    const other = PAIR('another computer', code.replace('-', ''), { phone: a.open, owner: b.open })
    for (const keys of [{ ...good, byOwner: good.byPhone }, { ...good, byPhone: by(makePair().secret, text) }, { ...good, byPhone: by(a.secret, other), byOwner: by(b.secret, other) }, { ...good, owner: a.open }, { ...good, phone: makePair('secp384r1').open }, { phone: a.open, owner: b.open }]) expect((await post('/pair', { code, name: 'x', keys })).status).toBe(400)
    // The same key twice would let the phone sign as the owner without a fingerprint.
    const same = PAIR(pin!, code.replace('-', ''), { phone: a.open, owner: a.open })
    expect((await post('/pair', { code, name: 'x', keys: { phone: a.open, owner: a.open, byPhone: by(a.secret, same), byOwner: by(a.secret, same) } })).status).toBe(400)
    // A page can't pass for the app, not even one that says it comes from here, and what comes without keys stays out.
    expect((await post('/pair', { code, name: 'x', keys: good }, { origin: at().origin })).status).toBe(403)
    expect((await post('/pair', { code, name: 'x' })).status).toBe(400)
    expect(service.phones.status().asking).toBeNull()
    expect((await post('/pair', { code, name: 'x', keys: good })).status).toBe(200)
  })
  it('gives a line only to the phone that signs its fresh number', async () => {
    const p = await pair(), q = await pair('Other')
    let heard = ''
    await line(p, { sign: (n) => { heard = by(p.phone, LINE(p.pin, n)); return heard } })
    await expect(line(p, { sign: () => heard })).rejects.toThrow('4003')
    await expect(line(p, { id: q.id })).rejects.toThrow('4003'); await expect(line(p, { id: 'nobody' })).rejects.toThrow('4003')
    await expect(line(p, { sign: (n) => by(p.owner, LINE(p.pin, n)) })).rejects.toThrow('4003')
    await expect(line(p, { sign: (n) => by(p.phone, LINE('another computer', n)) })).rejects.toThrow('4003')
    await expect(line(p, { headers: { origin: 'https://evil.example' } })).rejects.toThrow(/403/); await expect(line(p, { headers: { origin: at().origin } })).rejects.toThrow(/403/)
    // Before it is known, a line answers nothing.
    const ws = new WebSocket(`wss://${at().host}/app`, [PROTOCOL], { rejectUnauthorized: false }); sockets.push(ws)
    const all: string[] = []; ws.on('message', (m) => all.push(String(m))); ws.on('error', () => {})
    const shut = new Promise((r) => ws.on('close', r)); ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'sessions.list' }))); await shut
    expect(all).toHaveLength(1); expect(all[0]).toContain('number')
  })
  it('does the everyday without a finger, and the rest only with one', async () => {
    const p = await pair(), l = await line(p)
    const chat = await l.ask('sessions.create', { kind: 'chat' }) as { id: string }
    await l.ask('sessions.update', { id: chat.id, title: 'From the phone' })
    expect(service.sessions.get(chat.id).title).toBe('From the phone')
    const settings = await l.ask('settings.get')
    for (const [m, v] of [['settings.set', { ...settings, overload: true }], ['sessions.update', { id: chat.id, permission: 'free-in-folder' }], ['sessions.create', { kind: 'work', folder }], ['sessions.create', { kind: 'work' }], ['sessions.update', { id: chat.id, kind: 'work' }], ['sessions.delete', { id: chat.id }], ['terminals.open', { folder, columns: 80, rows: 20 }], ['connections.add', { kind: 'openai', key: 'k' }], ['pocket.folders', { at: null }], ['phones.remove', { id: p.id }]] as const) {
      await expect(l.ask(m, v), m).rejects.toMatchObject({ needs: 'owner' })
    }
    expect(service.sessions.get(chat.id).permission).not.toBe('free-in-folder')
    await l.owner('settings.set', { ...settings, overload: true }); expect((await l.ask('settings.get')).overload).toBe(true)
    await l.owner('sessions.delete', { id: chat.id }); expect(await l.ask('sessions.list')).toEqual([])
  })
  it('never hears of a chat that isn\'t kept', async () => {
    const l = await line(await pair()), { id } = await service.handlers['sessions.create']({ kind: 'chat', modelId: 'm1', unkept: true })
    expect(await l.ask('sessions.list')).toEqual([]); await expect(l.ask('sessions.messages', { id })).rejects.toThrow('no longer exists'); await expect(l.ask('pocket.send', { id: 'message-number-0009', sessionId: id, text: 'a' })).rejects.toThrow('no longer exists')
    await expect(l.ask('sessions.create', { kind: 'chat', unkept: true })).rejects.toThrow('at the computer')
  })
  it('searches, asks again, shortens and starts fresh without a finger, like a message', async () => {
    const l = await line(await pair()), { id } = service.sessions.create({ kind: 'chat', modelId: 'm1' }), stats = { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
    for (const [q, a] of [['a', `slow notes ${'apples '.repeat(700)}`], ['b', 'OLDANSWER']] as const) { service.log.append(id, { type: 'message.user', messageId: `u${q}`, text: `question ${q}`, from: 'window' }); service.log.append(id, { type: 'answer.started', messageId: q, modelId: 'm1', effort: 'low' }); service.log.append(id, { type: 'answer.done', messageId: q, text: a, thinking: '', stats }) }
    const idle = (): Promise<void> => expect.poll(() => service.sessions.get(id).state === 'idle' && !service.chat.working(id), { timeout: 10_000 }).toBe(true)
    expect(await l.ask('sessions.search', { text: 'oldanswer' })).toMatchObject([{ id, piece: 'OLDANSWER' }]); expect(await l.ask('sessions.search', { text: '' })).toEqual([])
    await l.ask('chat.again', { sessionId: id }); await idle(); expect(JSON.stringify(await l.ask('sessions.messages', { id }))).not.toContain('OLDANSWER')
    // A message from the phone waits while notes are written, and goes by itself afterwards.
    const notes = l.ask('sessions.shorten', { id }); await expect.poll(() => service.chat.working(id)).toBe(true)
    await l.ask('pocket.send', { id: 'message-number-0001', sessionId: id, text: 'from the phone' }); await notes
    await expect.poll(() => service.sessions.messages(id).at(-1)!.text, { timeout: 10_000 }).toContain('from the phone'); await idle()
    const made = await l.ask('sessions.fresh', { id }); expect((await l.ask('sessions.list')).map((s: { id: string }) => s.id)).toContain(made.id)
    for (const [m, v] of [['sessions.search', {}], ['sessions.search', { text: 'x'.repeat(401) }], ['chat.again', { sessionId: id, modelId: 'other' }], ['sessions.shorten', { id: '' }], ['sessions.fresh', { id, folder }]] as const) await expect(l.ask(m, v), m).rejects.toThrow('not valid')
  })
  it('wants the finger for a yes to something risky, and not for a change or a no', async () => {
    const l = await line(await pair()), { id } = service.sessions.create({ kind: 'chat', modelId: 'm1' }), once = (callId: string): object => ({ sessionId: id, callId, decision: 'once' })
    service.log.append(id, { type: 'answer.started', messageId: 'a', modelId: 'm1', effort: 'low' })
    service.log.append(id, { type: 'answer.step', messageId: 'a', text: '', thinking: '', calls: ['delete', 'edit', 'later'].map((callId) => ({ callId, tool: 'run_command', input: '{}' })), stats: { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 } })
    for (const [callId, risk] of [['delete', 'risky'], ['edit', 'change']] as const) service.log.append(id, { type: 'tool.asked', callId, messageId: 'a', tool: 'run_command', input: {}, risk, summary: callId, needsYou: true })
    // Nothing really waits here, so an answer that gets through finds no question.
    const through = /no longer open/
    await expect(l.ask('tools.answer', once('delete'))).rejects.toMatchObject({ needs: 'owner' }); await expect(l.owner('tools.answer', once('delete'))).rejects.toThrow(through)
    await expect(l.ask('tools.answer', once('edit'))).rejects.toThrow(through); await expect(l.ask('tools.answer', { ...once('delete'), decision: 'no' })).rejects.toThrow(through)
    // What nobody asked yet, or what doesn't exist, counts as risky.
    for (const c of ['later', 'nothing']) await expect(l.ask('tools.answer', once(c)), c).rejects.toMatchObject({ needs: 'owner' })
  })
  it('refuses a repeated, changed, borrowed or late yes', async () => {
    const p = await pair(), q = await pair('Other'), make = async (): Promise<{ l: Line; id: string; proof: { number: string; text: string; by: string } }> => {
      const l = await line(p), { id } = await l.ask('sessions.create', { kind: 'chat' }), { number } = await l.ask('pocket.number'), text = JSON.stringify({ id })
      return { l, id, proof: { number, text, by: by(p.owner, REQUEST(p.pin, number, 'sessions.delete', text)) } }
    }
    const no = /not signed by the owner/
    const { l, id, proof } = await make(), other = (await l.ask('sessions.create', { kind: 'chat' })).id
    await expect(l.ask('sessions.delete', undefined, { ...proof, text: JSON.stringify({ id: other }) })).rejects.toThrow(no)
    // A number is used up by a wrong try as well.
    await expect(l.ask('sessions.delete', undefined, proof)).rejects.toThrow(no)
    const b = await make(); await b.l.ask('sessions.delete', undefined, b.proof); await expect(b.l.ask('sessions.delete', undefined, b.proof)).rejects.toThrow(no)
    const c = await make(); await expect(c.l.ask('settings.set', undefined, c.proof)).rejects.toThrow(no)
    const d = await make(), another = await line(p); await expect(another.ask('sessions.delete', undefined, d.proof)).rejects.toThrow(no)
    const e = await make(); await expect(e.l.ask('sessions.delete', undefined, { ...e.proof, by: by(p.phone, REQUEST(p.pin, e.proof.number, 'sessions.delete', e.proof.text)) })).rejects.toThrow(no)
    const f = await make(); await expect(f.l.ask('sessions.delete', undefined, { ...f.proof, by: by(q.owner, REQUEST(p.pin, f.proof.number, 'sessions.delete', f.proof.text)) })).rejects.toThrow(no)
    const g = await make(); now += 61_000; await expect(g.l.ask('sessions.delete', undefined, g.proof)).rejects.toThrow(no)
    // What the frame says next to the proof doesn't count.
    const h = await make(); await h.l.ask('sessions.delete', { id: other }, h.proof)
    const left = service.sessions.list().map((s) => s.id)
    expect(left).toContain(id); expect(left).toContain(other); expect(left).not.toContain(h.id); expect(left).not.toContain(b.id)
  })
  it('cuts a line that keeps guessing', async () => {
    const p = await pair(), l = await line(p), shut = new Promise((r) => l.ws.on('close', r))
    for (let i = 0; i < 5; i++) void l.ask('settings.set', undefined, { number: 'x', text: '{}', by: 'AAAA' }).catch(() => {})
    await shut
  })
  it('never gets the code of the door, a stored key, or a way to let others in', async () => {
    const p = await pair(), l = await line(p)
    service.phones.pair(); const { code } = service.phones.status().pairing!
    for (const m of ['phones.status', 'phones.pair', 'phones.admit', 'phones.open', 'chat.send']) await expect(l.owner(m, m === 'phones.admit' ? { id: 'x', yes: true } : null), m).rejects.toThrow('Unknown request.')
    const q = await pair('Old phone'); expect(await l.owner('phones.remove', { id: q.id })).toBeNull()
    expect(JSON.stringify(l.news)).not.toContain(code); expect(l.news.some((n) => n.topic === 'phones')).toBe(false)
    const secret = 'sk-very-secret-key-123456'
    await l.owner('connections.add', { kind: 'custom', name: 'Mine', address: 'http://127.0.0.1:9', key: secret }).catch(() => {})
    const all = JSON.stringify([await l.ask('connections.list'), l.news])
    expect(all).not.toContain(secret)
  })
  it('opens a terminal with one yes, for this line only', async () => {
    const work = mkdtempSync(join(tmpdir(), 'app-work-')), p = await pair(), l = await line(p), m = await line(p)
    try {
      const t = await l.owner('terminals.open', { folder: work, columns: 80, rows: 20 }) as { id: string }
      await l.ask('terminals.write', { id: t.id, data: 'echo one-two\r' })
      await expect.poll(() => JSON.stringify(l.news.filter((n) => n.topic === 'terminal.output')), { timeout: 15_000 }).toContain('one-two')
      expect(m.news.some((n) => n.topic === 'terminal.output')).toBe(false)
      await expect(m.ask('terminals.write', { id: t.id, data: 'x' })).rejects.toMatchObject({ needs: 'owner' }); await expect(m.ask('terminals.read', { id: t.id })).rejects.toMatchObject({ needs: 'owner' })
      // After a cut the phone takes it up again with one finger, and only this one.
      const u = await l.owner('terminals.open', { folder: work, columns: 80, rows: 20 }) as { id: string }
      expect((await m.owner('terminals.read', { id: t.id })).data).toContain('one-two')
      await m.ask('terminals.write', { id: t.id, data: 'echo three-four\r' })
      await expect.poll(() => JSON.stringify(m.news.filter((n) => n.topic === 'terminal.output')), { timeout: 15_000 }).toContain('three-four')
      await expect(m.ask('terminals.write', { id: u.id, data: 'x' })).rejects.toMatchObject({ needs: 'owner' }); await expect(m.owner('terminals.read', { id: 'gone' })).rejects.toThrow()
      await l.ask('terminals.close', { id: t.id }); await l.ask('terminals.close', { id: u.id })
    } finally { rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) }
  }, 25_000)
  it('shows folders by name after one yes', async () => {
    const work = mkdtempSync(join(tmpdir(), 'app-work-')), p = await pair(), l = await line(p)
    try {
      mkdirSync(join(work, 'inner')); mkdirSync(join(work, '.hidden')); writeFileSync(join(work, 'note.txt'), 'x')
      expect(((await l.owner('pocket.folders', { at: null })) as { folders: unknown[] }).folders.length).toBeGreaterThan(1)
      expect((await l.ask('pocket.folders', { at: work }) as { folders: { name: string }[] }).folders.map((f) => f.name)).toEqual(['inner'])
      for (const bad of ['relative', '\\\\server\\share', '//server/share', join(work, 'note.txt'), join(work, 'nothing')]) await expect(l.ask('pocket.folders', { at: bad }), bad).rejects.toThrow()
    } finally { rmSync(work, { recursive: true, force: true }) }
  })
  it('is out at once when the computer removes it', async () => {
    const p = await pair(), l = await line(p), shut = new Promise((r) => l.ws.on('close', r))
    service.phones.remove(p.id); await shut
    await expect(line(p)).rejects.toThrow('4003')
  })
  it('is forgotten after 90 days without a visit', async () => {
    const p = await pair(); now += 91 * 86_400_000
    await expect(line(p)).rejects.toThrow('4003'); expect(service.phones.status().phones).toEqual([])
  })
})
