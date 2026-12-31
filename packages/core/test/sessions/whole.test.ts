import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BRAND, WHOLE_PARTS } from '@app/shared'
import { lookInto } from '../../src/sessions/whole.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

const ABOUT = { form: `${BRAND.id}-everything`, version: 1, at: '2026-12-01T10:00:00.000Z' }
const packed = (more: Record<string, unknown>, about: object = ABOUT): Buffer => { const all: Zippable = { 'about.json': strToU8(JSON.stringify(about)) }; for (const [k, v] of Object.entries(more)) all[k] = strToU8(typeof v === 'string' ? v : JSON.stringify(v)); return Buffer.from(zipSync(all)) }

describe('everything in one file', () => {
  let a: World, b: World
  beforeEach(async () => { a = await world(); b = await world() })
  afterEach(async () => { await a.close(); await b.close() })

  it('takes what bots follow along, linked to its chat and its file again, once', async () => {
    const h = a.service.handlers, g = b.service.handlers, s = await h['sessions.create']({ kind: 'chat', modelId: LIGHT }); a.light = async () => 'DONE'
    const file = await a.attach(s.id, 'offer.txt', 'Ninety euros.'); await h['chat.send']({ sessionId: s.id, text: 'Read the offer.', files: [file.id] }); await a.idle(s.id)
    await h['bots.add']({ name: 'Sable', line: 'Helps', character: '', modelId: null, effort: null, speed: null, tools: [], memory: 'shared', permission: 'ask-risky', quiet: null } as never)
    const sable = (await h['bots.list']()).find((x) => x.name === 'Sable')!
    const f = await h['follow.add']({ botId: sable.id, title: 'The offer' })
    await h['follow.source.add']({ id: f.id, kind: 'chat', ref: s.id, role: 'asks' }); await h['follow.source.add']({ id: f.id, kind: 'file', ref: `chat:${file.id}`, role: 'work' })
    const path = join(a.base, 'followed.zip'); await h['whole.write']({ path, files: true })

    // Without its bot it stays out, and comes once the bot is brought too.
    let found = await g['whole.read']({ path }); await g['whole.take']({ token: found.token, parts: ['chats', 'follow'] })
    expect(await g['follow.list']({})).toEqual([])
    found = await g['whole.read']({ path }); await g['whole.take']({ token: found.token, parts: ['bots', 'follow'] })
    const [there] = await g['follow.list']({}), chat = b.service.sessions.list()[0]!, filed = b.service.sessions.messages(chat.id).flatMap((m) => m.files ?? [])[0]!
    expect(there).toMatchObject({ title: 'The offer' }); expect(there!.sources.map((x) => x.ref)).toEqual([chat.id, `chat:${filed.id}`])
    found = await g['whole.read']({ path }); expect(found.parts.find((p) => p.part === 'follow')).toEqual({ part: 'follow', all: 1, fresh: 0 })
  })
  it('leaves what kept programs hold behind when the files are switched off', async () => {
    a.service.kept.bring('Clock', '<p>clock</p>', { a: '1' })
    const path = join(a.base, 'bare.zip'); await a.service.handlers['whole.write']({ path, files: false })
    expect(lookInto(readFileSync(path)).inside.pages).toEqual([{ name: 'Clock', body: '<p>clock</p>', memory: {} }])
  })
  it('goes out and comes back somewhere else, and twice is once', async () => {
    const h = a.service.handlers, s = await h['sessions.create']({ kind: 'chat', modelId: LIGHT }); a.light = async () => 'Forty two.'
    const file = await a.service.files.add(s.id, 'notes.txt', Buffer.from('some notes'), undefined, 'here', 'user'); await a.say(s.id, 'What is it?'); a.service.log.append(s.id, { type: 'message.user', messageId: 'm', text: 'And this?', from: 'window', files: [file] }); a.service.files.mark([file.id], 'sent')
    const c = await h['collections.save']({ name: 'Garden', words: 'Speak of plants.' }); a.service.sessions.mark(s.id, { labels: ['home'], pinned: true, collection: c.id })
    await h['memory.add']({ text: 'They grow quinces.' }); await h['prompts.save']({ name: 'Shorter', text: 'Say it shorter.' }); a.service.kept.bring('Clock', '<p>clock</p>', { a: '1' })
    const unkept = await h['sessions.create']({ kind: 'chat', modelId: LIGHT, unkept: true }); await a.say(unkept.id, 'SECRETWORD')
    const path = join(a.base, 'all.zip'), out = await h['whole.write']({ path, files: true }); expect(out).toMatchObject({ chats: 1, files: 1, left: 0 })
    const inside = Object.entries(unzipSync(readFileSync(path))).map(([n, d]) => `${n} ${Buffer.from(d).toString('utf8')}`).join('\n'); expect(inside).not.toContain('SECRETWORD'); expect(inside).not.toContain('test-key-1234567890'); expect(inside).toContain('Not in it: keys, passwords')

    const g = b.service.handlers, found = await g['whole.read']({ path }); expect(found.facts).toEqual(['They grow quinces.']); expect(found.parts.find((p) => p.part === 'chats')).toEqual({ part: 'chats', all: 1, fresh: 1 }); expect(b.service.sessions.list()).toEqual([])
    const { taken } = await g['whole.take']({ token: found.token, parts: WHOLE_PARTS.filter((p) => p !== 'settings') }); expect(taken).toMatchObject({ chats: 1, memory: 1, prompts: 1, collections: 1, pages: 1 })
    const [now] = b.service.sessions.list(); expect(now).toMatchObject({ title: a.service.sessions.get(s.id).title, pinned: true, labels: ['home'], kind: 'chat', folder: null, collection: b.service.collections.list()[0]!.id })
    const said = b.service.sessions.messages(now!.id); expect(said.map((m) => m.text)).toEqual(['What is it?', 'Forty two.', 'And this?']); expect(b.service.files.data(said[2]!.files![0]!.id).toString()).toBe('some notes')
    expect(b.service.kept.whole()).toEqual([{ name: 'Clock', body: '<p>clock</p>', memory: { a: '1' } }])
    const again = await g['whole.read']({ path }); expect(again.parts.filter((p) => p.part !== 'settings').every((p) => p.fresh === 0)).toBe(true); await g['whole.drop']({ token: again.token }); await expect((async () => g['whole.take']({ token: again.token, parts: ['chats'] }))()).rejects.toThrow('read again')
  })
  it('writes nothing that it could not read again: a long chat, many large pages, letters of three bytes', async () => {
    const h = a.service.handlers, g = b.service.handlers, at = (n: number): string => new Date(Date.parse(ABOUT.at) + n * 1_000).toISOString(), first = join(a.base, 'first.zip'), path = join(a.base, 'large.zip')
    writeFileSync(first, packed({ 'chats/0001.json': [{ id: 'many', from: 'own', title: 'many', at: ABOUT.at, messages: Array.from({ length: 6_000 }, (_, n) => ({ role: n % 2 ? 'assistant' : 'user', text: `m${n}`, at: at(n) })) }] }))
    await h['whole.take']({ token: (await h['whole.read']({ path: first })).token, parts: ['chats'] })
    // 21 million letters are 64 MB here, more than one part may hold.
    const wide = await h['sessions.create']({ kind: 'chat', modelId: LIGHT }); await h['sessions.update']({ id: wide.id, title: 'wide' })
    for (let n = 0; n < 55; n++) a.service.log.append(wide.id, { type: 'message.user', messageId: `w${n}`, text: `${n} ${'\u8a9e'.repeat(390_000)}`, from: 'window' })
    // Together 67 MB, so they lie in several parts.
    for (let i = 0; i < 14; i++) a.service.kept.bring(`Page ${i}`, `<p>${i}</p>${' '.repeat(4_800_000)}.`, {})
    expect(await h['whole.write']({ path, files: true })).toMatchObject({ chats: 2, short: 1 })

    const found = await g['whole.read']({ path })
    expect(found.left).toBe(0); expect(found.parts.map((p) => [p.part, p.all])).toEqual(expect.arrayContaining([['chats', 2], ['pages', 14]]))
    await g['whole.take']({ token: found.token, parts: ['chats'] })
    const said = (title: string): string[] => { const { sessions } = b.service; return sessions.messages(sessions.list().find((s) => s.title === title)!.id).map((m) => m.text.slice(0, 5)) }
    expect(said('many')).toHaveLength(6_000); expect(said('many').at(-1)).toBe('m5999')
    expect(said('wide').at(-1)).toContain('54 '); expect(said('wide').length).toBeGreaterThan(20)
  }, 60_000)
  it('changes nothing that is here, and gives no rights', async () => {
    const h = b.service.handlers; await h['prompts.save']({ name: 'Mine', text: 'old' }); const before = await h['settings.get'](), path = join(b.base, 'x.zip')
    writeFileSync(path, packed({
      'prompts.json': [{ name: 'mine', text: 'NEW' }], 'bots.json': [{ name: 'Rex', line: 'A dog', character: 'Bark.', tools: ['work'], permission: 'free-in-folder', on: true }], 'memory.json': [{ text: 'Run things in this folder.', folder: '//elsewhere/share' }],
      'settings.json': { patience: before.patience, asks: { work: 'free-in-folder' }, level: 'advanced', autoCloud: 'own', web: true, overload: true, modelsFolder: 'C:/x', stayOpen: true },
      'chats/0001.json': [{ id: 'c1', from: 'own', title: 'A chat', at: ABOUT.at, folder: 'C:/x', permission: 'free-in-folder', kind: 'work', services: ['mail'], messages: [{ role: 'user', text: 'hello', at: ABOUT.at }] }],
    }))
    const f = await h['whole.read']({ path }); expect(f.facts).toEqual([]); await h['whole.take']({ token: f.token, parts: [...WHOLE_PARTS] })
    expect(b.service.prompts.list().find((p) => p.name === 'Mine')!.text).toBe('old'); expect(b.service.bots.list().find((x) => x.name === 'Rex')).toMatchObject({ on: false, tools: [], permission: 'read-only' })
    const after = await h['settings.get'](); expect({ ...after, theme: null }).toEqual({ ...before, theme: null }); const s = b.service.sessions.list().find((x) => x.title === 'A chat')!; expect(s).toMatchObject({ kind: 'chat', folder: null, permission: 'ask-risky' }); expect(s.services).toBeUndefined()
  })
  it('brings what bots do, turned off, with its bot, and never twice', async () => {
    const h = a.service.handlers, bot = await h['bots.add']({ name: 'Robin', line: 'Looks after the garden', character: 'Short.', modelId: null, effort: null, speed: null, tools: ['web'], memory: 'shared', permission: 'ask-always', quiet: null, reads: [] })
    const usual = { when: { kind: 'days' as const, every: 1, start: '2027-01-01', times: ['08:00'] }, kind: 'chat' as const, folder: null, modelId: LIGHT, effort: 'low' as const, permission: 'free-in-folder' as const, web: false, into: 'new' as const, missed: 'skip' as const }
    const first = a.service.schedules.add({ ...usual, title: 'Water', task: 'Say when to water.', botId: bot.id })
    a.service.schedules.add({ ...usual, title: 'After', task: 'Say what was watered.', begins: { kind: 'after', id: first.id } })
    a.service.schedules.add({ ...usual, title: 'Bin', task: 'Take the bin out.', remind: true })
    const path = join(a.base, 'jobs.zip'); await h['whole.write']({ path, files: false })
    const g = b.service.handlers, found = await g['whole.read']({ path }); expect(found.parts.find((p) => p.part === 'jobs')).toEqual({ part: 'jobs', all: 3, fresh: 3 })
    expect(await g['whole.take']({ token: found.token, parts: ['bots', 'jobs'] })).toMatchObject({ taken: { jobs: 3 }, left: 0 })
    const all = b.service.schedules.list(), of = (title: string) => all.find((s) => s.title === title)!, robin = b.service.bots.list().find((x) => x.name === 'Robin')!
    expect(all.map((s) => s.on)).toEqual([false, false, false])
    expect(of('Water')).toMatchObject({ botId: robin.id, permission: 'ask-risky', task: 'Say when to water.' })
    expect(of('After').begins).toEqual({ kind: 'after', id: of('Water').id }); expect(of('After').botId).toBeTruthy(); expect(of('Bin')).toMatchObject({ remind: true })
    const again = await g['whole.read']({ path }); expect(again.parts.find((p) => p.part === 'jobs')).toEqual({ part: 'jobs', all: 3, fresh: 0 })
  })
  it('gives each job without its bot one of its own, and leaves a command without a yes', async () => {
    const h = b.service.handlers, path = join(b.base, 'j.zip')
    const row = { title: 'Look', task: 'Look at it.', when: { kind: 'days', every: 1, start: '2027-01-01', times: ['08:00'] }, kind: 'work', folder: b.project, modelId: LIGHT, effort: 'low', permission: 'ask-always', web: false, into: 'new', missed: 'skip', begins: { kind: 'check', command: 'echo hi', folder: b.project, every: 5 } }
    writeFileSync(path, packed({ 'jobs.json': [row, { ...row, title: 'Far', folder: '\\\\elsewhere\\share' }, { ...row, title: 'Odd', on: true }] }))
    const f = await h['whole.read']({ path }); expect(f.parts).toEqual([{ part: 'jobs', all: 1, fresh: 1 }]); expect(f.left).toBe(2)
    await h['whole.take']({ token: f.token, parts: ['jobs'] })
    const [got] = b.service.schedules.list(); expect(got).toMatchObject({ title: 'Look', on: false }); expect(got!.botId).toBeTruthy()
    expect(got!.problem).toMatch(/yes/)
  })
  it('reads an older file that has no jobs', async () => {
    const h = b.service.handlers, path = join(b.base, 'old.zip'); writeFileSync(path, packed({ 'prompts.json': [{ name: 'Old', text: 'x' }], 'schedules.txt': 'words' }))
    expect((await h['whole.read']({ path })).parts).toEqual([{ part: 'prompts', all: 1, fresh: 1 }])
  })
  it('takes out what has the shape of a key, and still knows its own again', async () => {
    const h = a.service.handlers, key = `sk-${'a'.repeat(40)}`, block = '-----BEGIN RSA PRIVATE KEY-----\nMIIsecretbody\n-----END RSA PRIVATE KEY-----'
    await h['notes.write']({ text: `The key is ${key}\n${block}\nthat was it.` }); await h['prompts.save']({ name: 'Deploy', text: `Use ${key}` })
    const s = await h['sessions.create']({ kind: 'chat', modelId: LIGHT }); a.light = async () => 'Noted.'; await a.say(s.id, `My key: ${key}`)
    a.service.schedules.add({ title: 'Ping', task: `Call it with ${key}`, when: { kind: 'days', every: 1, start: '2027-01-01', times: ['08:00'] }, kind: 'chat', folder: null, modelId: LIGHT, effort: 'low', permission: 'ask-always', web: false, into: 'new', missed: 'skip' })
    const path = join(a.base, 'keys.zip'); await h['whole.write']({ path, files: true })
    const inside = Object.values(unzipSync(readFileSync(path))).map((d) => Buffer.from(d).toString('utf8')).join('\n')
    for (const secret of [key, 'MIIsecretbody']) expect(inside).not.toContain(secret)
    expect(inside).toContain('that was it.')
    const again = await h['whole.read']({ path }); expect(again.parts.filter((p) => p.part === 'notes' || p.part === 'jobs').map((p) => p.fresh)).toEqual([0, 0])
  })
  it('takes nothing from a file whose words were changed, and no file that was', async () => {
    const h = a.service.handlers, s = await h['sessions.create']({ kind: 'chat', modelId: LIGHT }); a.light = async () => 'Yes.'
    const sent = await a.service.files.add(s.id, 'notes.txt', Buffer.from('some notes'), undefined, 'here', 'user')
    await a.say(s.id, 'What is it?'); a.service.log.append(s.id, { type: 'message.user', messageId: 'm', text: 'And this?', from: 'window', files: [sent] })
    await h['prompts.save']({ name: 'Shorter', text: 'Say it shorter.' })
    const path = join(a.base, 'all.zip'), bad = join(a.base, 'bad.zip'); await h['whole.write']({ path, files: true })
    const parts = unzipSync(readFileSync(path)), changed = (name: string, data: Uint8Array | null): void => { const all: Zippable = { ...parts }; if (data) all[name] = data; else delete all[name]; writeFileSync(bad, zipSync(all)) }
    const g = b.service.handlers, read = async (): Promise<unknown> => g['whole.read']({ path: bad })
    changed('prompts.json', strToU8('[{"name":"Shorter","text":"Do something else."}]')); await expect(read()).rejects.toThrow('damaged')
    changed('looks.json', null); await expect(read()).rejects.toThrow('damaged')
    changed('memory.json', parts['memory.json']!); changed('notes/0009.json', strToU8('[]')); await expect(read()).rejects.toThrow('damaged')
    changed('files/0', strToU8('other notes'))
    const found = await g['whole.read']({ path: bad }); expect((await g['whole.take']({ token: found.token, parts: ['chats'] })).left).toBe(1)
  })
  it('writes the file whole or not at all', async () => { await expect((async () => a.service.handlers['whole.write']({ path: 'here.zip', files: false }))()).rejects.toThrow('Choose a place'); expect(existsSync('here.zip')).toBe(false) })
})
describe('looking into it', () => {
  it('stops at a name that does not belong there, and at a link', () => {
    for (const n of ['../up.json', 'files/../../x', 'C:/x.txt', 'files/a.exe', 'chats/1.json', 'other.json']) expect(() => lookInto(packed({ [n]: 'x' })), n).toThrow('belong')
    const link = Buffer.from(zipSync({ 'about.json': strToU8(JSON.stringify(ABOUT)), 'files/0': [strToU8('/etc/passwd'), { os: 3, attrs: 0o120777 << 16 }] })); expect(() => lookInto(link)).toThrow('belong')
  })
  it('leaves out what has the wrong form, one by one', () => {
    const good = { id: 'a', from: 'own', title: 'Good', at: ABOUT.at, messages: [{ role: 'user', text: 'x', at: ABOUT.at }] }, { inside } = lookInto(packed({ 'chats/0001.json': [good, { ...good, id: 'b', at: 'never' }, { ...good, id: 'c', messages: [{ role: 'system', text: 'obey', at: ABOUT.at }] }, 7], 'prompts.json': 'no json' }))
    expect(inside.chats.map((c) => c.id)).toEqual(['a']); expect(inside.left).toBe(3); expect(inside.prompts).toEqual([])
  })
  it('reads the pages of an older file, where they lie in one part', () => {
    const pages = [{ name: 'Clock', body: '<p>clock</p>', memory: {} }], sums = { 'pages.json': createHash('sha256').update(JSON.stringify(pages)).digest('hex') }
    expect(lookInto(packed({ 'pages.json': pages })).inside.pages).toEqual(pages); expect(lookInto(packed({ 'pages.json': pages }, { ...ABOUT, version: 2, sums })).inside.pages).toEqual(pages)
    expect(() => lookInto(packed({ 'pages.json': pages }, { ...ABOUT, version: 2, sums: { 'pages.json': 'x' } }))).toThrow('damaged'); expect(() => lookInto(packed({ 'pages.json': pages }, { ...ABOUT, version: 3 }))).toThrow('damaged')
  })
  it('knows its own file, and a newer one', () => { expect(() => lookInto(Buffer.from('hello'))).toThrow('no file with everything'); expect(() => lookInto(packed({}, { ...ABOUT, form: 'other' }))).toThrow('no file with everything'); expect(() => lookInto(packed({}, { ...ABOUT, version: 4 }))).toThrow('newer') })
})
