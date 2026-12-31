import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyEvent, type ChatFile, type EventBody, type Message, type Push, type Session } from '@app/shared'
import { needsOwner } from '../../src/phone/allowed.ts'
import { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import { pieces } from '../../src/sessions/context.ts'
import type { Shelf } from '../../src/shelf.ts'
import { openUndo } from '../../src/undo/index.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs')
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
const stats = { readTokens: 5, cachedTokens: 0, writtenTokens: 3, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
let base: string, folder: string, project: string, service: Service
const start = async (): Promise<Service> => {
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => [{ id: 'm1', specId: 'dense-4b', name: 'Small', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' }], addModels: async () => [], removeModel: async () => {},
    engineBuilds: () => [], bestEngine: () => null, engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  const s = new Service({ folder, version: '0', shelf, readHardware: async () => LAPTOP, undo: await openUndo(join(folder, 'undo')), engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })) })
  await s.ready
  return s
}
beforeEach(async () => { base = mkdtempSync(join(tmpdir(), 'back-')); folder = join(base, 'app'); project = join(base, 'project'); mkdirSync(folder); mkdirSync(project); writeFileSync(join(folder, 'engine.exe'), ''); writeFileSync(join(project, 'a.txt'), 'one\ntwo\n'); service = await start() })
afterEach(async () => { await service.close().catch(() => {}); rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

const until = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 600; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 15)) } throw new Error('It took too long.') }
const idle = (id: string): Promise<void> => until(() => service.sessions.get(id).state === 'idle' && !service.chat.working(id))
const messages = (id: string): Message[] => service.sessions.messages(id)
const types = (id: string): string[] => service.log.ofSession(id).map((e) => e.type)
const chat = (): Promise<Session> => Promise.resolve(service.sessions.create({ kind: 'chat', modelId: 'm1' }))
const code = async (): Promise<Session> => { const s = await service.handlers['sessions.create']({ kind: 'work', folder: project, modelId: 'm1' }); return service.sessions.update(s.id, { permission: 'free-in-folder' }) }
const send = async (id: string, text: string): Promise<void> => { await service.handlers['chat.send']({ sessionId: id, text }); await idle(id) }
let n = 0
/** An exchange from earlier, without asking the model. */
const past = (id: string, q: string, a: string): void => {
  const k = ++n
  service.log.append(id, { type: 'message.user', messageId: `u${k}`, text: q, from: 'window' }); service.log.append(id, { type: 'answer.started', messageId: `a${k}`, modelId: 'm1', effort: 'low' }); service.log.append(id, { type: 'answer.done', messageId: `a${k}`, text: a, thinking: '', stats })
}
const long = (word: string): string => `${word} `.repeat(800)
const memory = (id: string): string[] => pieces(service.log.ofSession(id), '', new Map()).map((p) => p.turn.content)

const h = (): Service['handlers'] => service.handlers
const upload = async (id: string, name: string, text: string): Promise<ChatFile> => {
  const data = Buffer.from(text), begun = await h()['files.begin']({ sessionId: id, name, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') })
  await h()['files.piece']({ id: begun.id, at: 0, data: data.toString('base64') })
  return h()['files.end']({ id: begun.id })
}
const plan = (...steps: unknown[]): string => `do ${JSON.stringify(steps)}`
const write = (text: string, word: string): string => plan([['read_file', { path: 'a.txt' }]], [['write_file', { path: 'a.txt', text: text }]], word)
const file = (): string => readFileSync(join(project, 'a.txt'), 'utf8')
const words = (id: string): string[] => messages(id).map((m) => m.text)
/** The window follows the events one by one. It has to show the same as somebody who opens the session now. */
const follow = (id: string): (() => Message[]) => {
  let list = messages(id)
  service.onPush((topic, data) => { if (topic === 'event' && (data as Push['event']).sessionId === id) list = applyEvent(list, data as Push['event']) })
  return () => list
}

describe('going back', () => {
  it('takes a message and all after it out of sight, for the user, the model and the search', async () => {
    const s = await chat(); past(s.id, 'apples', 'ONE'); past(s.id, 'pears', 'TWO'); past(s.id, 'plums', 'THREE')
    const seen = follow(s.id), find = async (t: string): Promise<number> => (await h()['sessions.search']({ text: t })).length
    expect(await find('plums')).toBe(1)
    expect(await h()['sessions.rewind']({ id: s.id, messageId: messages(s.id)[2]!.id })).toEqual({ text: 'pears', files: [], restored: [], left: [] })
    expect(words(s.id)).toEqual(['apples', 'ONE']); expect(seen()).toEqual(messages(s.id))
    expect(memory(s.id)).toHaveLength(2); expect(memory(s.id).join()).not.toMatch(/pears|TWO|plums/)
    expect([await find('plums'), await find('pears'), await find('apples')]).toEqual([0, 0, 1])
    await send(s.id, 'cherries'); expect(messages(s.id).at(-1)!.text).toContain('cherries (4 messages')
    const kept = messages(s.id); expect(seen()).toEqual(kept)
    await service.close(); service = await start(); expect(messages(s.id)).toEqual(kept); expect([await find('plums'), await find('cherries')]).toEqual([0, 1])
  })
  it('keeps an answer and takes what came after it', async () => {
    const s = await chat(); past(s.id, 'apples', 'ONE'); past(s.id, 'pears', 'TWO')
    const [, one, , two] = messages(s.id)
    expect((await h()['sessions.rewind']({ id: s.id, messageId: one!.id })).text).toBe(''); expect(words(s.id)).toEqual(['apples', 'ONE'])
    await expect(h()['sessions.rewind']({ id: s.id, messageId: one!.id })).rejects.toThrow('Nothing comes after')
    await expect(h()['sessions.rewind']({ id: s.id, messageId: two!.id })).rejects.toThrow('no longer there')
  })
  it('brings everything back, also after several steps, until something new is written', async () => {
    const s = await chat(); for (const q of ['a', 'b', 'c']) past(s.id, `${q}question`, `${q}answer`)
    const was = messages(s.id), mind = memory(s.id), find = async (t: string): Promise<number> => (await h()['sessions.search']({ text: t })).length
    await h()['sessions.rewind']({ id: s.id, messageId: was[4]!.id }); await h()['sessions.rewind']({ id: s.id, messageId: was[2]!.id })
    expect(words(s.id)).toHaveLength(2); expect(await find('cquestion')).toBe(0)
    await service.close(); service = await start()
    expect(await h()['sessions.return']({ id: s.id })).toEqual(was); expect(memory(s.id)).toEqual(mind); expect(await find('cquestion')).toBe(1)
    await expect(h()['sessions.return']({ id: s.id })).rejects.toThrow('nothing to bring back')
    await h()['sessions.rewind']({ id: s.id, messageId: was[4]!.id }); await send(s.id, 'new')
    await expect(h()['sessions.return']({ id: s.id })).rejects.toThrow('nothing to bring back')
    await h()['sessions.rewind']({ id: s.id, messageId: messages(s.id)[4]!.id }); expect((await h()['sessions.return']({ id: s.id })).map((m) => m.text)).toEqual(['aquestion', 'aanswer', 'bquestion', 'banswer', 'new', expect.stringContaining('new')])
  })
  it('says how full the window is then, and again when all is back', async () => {
    const s = await chat(); past(s.id, long('apples'), 'ONE'); await send(s.id, long('pears'))
    const full = (await h()['sessions.context']({ id: s.id }))!
    await h()['sessions.rewind']({ id: s.id, messageId: messages(s.id)[2]!.id })
    const less = (await h()['sessions.context']({ id: s.id }))!; expect(less.used).toBeLessThan(full.used); expect(less.parts.instructions).toBe(full.parts.instructions)
    await h()['sessions.rewind']({ id: s.id, messageId: messages(s.id)[0]!.id })
    await h()['sessions.return']({ id: s.id }); expect(await h()['sessions.context']({ id: s.id })).toEqual(full)
  })
  it('forgets notes that were written later, so the model knows the early part in full again', async () => {
    const s = await chat(); past(s.id, long('apples'), 'ONE'); past(s.id, 'pears', 'TWO')
    const mind = memory(s.id).slice(0, 2)
    await h()['sessions.shorten']({ id: s.id }); expect(memory(s.id)[0]).toContain('Your own notes')
    await h()['sessions.rewind']({ id: s.id, messageId: messages(s.id)[2]!.id }); expect(memory(s.id)).toEqual(mind)
  })
  it('waits for the end of an answer', async () => {
    const s = await chat(); past(s.id, 'apples', 'ONE')
    const m = messages(s.id)
    await h()['chat.send']({ sessionId: s.id, text: 'slow answer please' })
    await expect(h()['sessions.rewind']({ id: s.id, messageId: m[0]!.id })).rejects.toThrow('still answering')
    await expect(h()['chat.edit']({ sessionId: s.id, messageId: m[0]!.id, text: 'x' })).rejects.toThrow('still answering')
    await expect(h()['sessions.return']({ id: s.id })).rejects.toThrow('still answering')
    // An earlier place is finished, so a new session can begin there meanwhile. The end is not.
    await expect(h()['sessions.fork']({ id: s.id, messageId: messages(s.id).at(-1)!.id })).rejects.toThrow('until this answer is finished')
    expect(words((await h()['sessions.fork']({ id: s.id, messageId: m[1]!.id })).session.id)).toEqual(['apples', 'ONE'])
    service.chat.stop(s.id); await idle(s.id)
  })
})

describe('files in a folder', () => {
  it('puts back what the answers after that place changed, when the user wants that', async () => {
    const s = await code(); await send(s.id, write('first', 'A')); await send(s.id, write('second', 'B')); await send(s.id, write('third', 'C'))
    const was = messages(s.id); expect(file()).toBe('third')
    const back = await h()['sessions.rewind']({ id: s.id, messageId: was[1]!.id, files: 'undo' })
    expect(back).toMatchObject({ restored: ['a.txt'], left: [] }); expect(file()).toBe('first'); expect(words(s.id)).toHaveLength(2); expect(messages(s.id)).toEqual(was.slice(0, 2))
    // Brought back, the answers say that their changes are undone. The files stay as they are.
    const all = await h()['sessions.return']({ id: s.id }); expect(all.map((m) => !!m.undone)).toEqual([false, false, false, true, false, true]); expect(file()).toBe('first')
    // Going back once more doesn't undo it twice.
    writeFileSync(join(project, 'a.txt'), 'mine'); expect((await h()['sessions.rewind']({ id: s.id, messageId: was[2]!.id, files: 'undo' })).restored).toEqual([]); expect(file()).toBe('mine')
  })
  it('leaves the files alone otherwise, and says which it could not put back', async () => {
    const s = await code(); await send(s.id, write('first', 'A')); await send(s.id, write('second', 'B'))
    const was = messages(s.id)
    await h()['sessions.rewind']({ id: s.id, messageId: was[2]!.id }); expect(file()).toBe('second')
    await h()['sessions.return']({ id: s.id }); writeFileSync(join(project, 'a.txt'), 'mine')
    expect(await h()['sessions.rewind']({ id: s.id, messageId: was[2]!.id, files: 'undo' })).toMatchObject({ restored: [], left: [{ path: 'a.txt' }] }); expect(file()).toBe('mine')
  })
  it('remembers that an early change was undone while there was more', async () => {
    const s = await code(); await send(s.id, write('first', 'A')); past(s.id, 'more', 'B')
    const [, a, more] = messages(s.id), seen = follow(s.id)
    await h()['changes.undo']({ sessionId: s.id, messageId: a!.id }); await h()['sessions.rewind']({ id: s.id, messageId: more!.id })
    expect(messages(s.id)[1]!.undone).toBeDefined(); expect(seen()).toEqual(messages(s.id)); expect(memory(s.id).at(-1)).toContain('I undid your changes')
  })
  it('lets the model change a file only after it read it again', async () => {
    const s = await code(); await send(s.id, plan([['read_file', { path: 'a.txt' }]], 'READ')); await h()['sessions.rewind']({ id: s.id, messageId: messages(s.id)[0]!.id })
    await send(s.id, plan([['write_file', { path: 'a.txt', text: 'x' }]], 'W')); expect(file()).toContain('two'); expect(messages(s.id)[1]!.steps![0]!.calls[0]!.state).toBe('failed')
  })
})

describe('editing a message', () => {
  it('takes the place of the old one and of all after it, and is answered', async () => {
    const s = await chat(); past(s.id, 'apples', 'ONE'); past(s.id, 'pears', 'TWO'); past(s.id, 'plums', 'THREE')
    const seen = follow(s.id)
    await h()['chat.edit']({ sessionId: s.id, messageId: messages(s.id)[2]!.id, text: 'cherries' }); await idle(s.id)
    expect(words(s.id)).toEqual(['apples', 'ONE', 'cherries', expect.stringContaining('cherries (4 messages')]); expect(seen()).toEqual(messages(s.id))
    // One line of the log holds both, so a crash in between can't leave only the gap.
    expect(types(s.id).filter((t) => t !== 'note.told').slice(-4)).toEqual(['session.rewound', 'message.user', 'answer.started', 'answer.done'])
  })
  it('gives the chat a new title when it began with the old words, not when the user wrote one', async () => {
    const s = await chat(); await send(s.id, 'How do I bake bread'); expect(service.sessions.get(s.id).title).toBe('How do I bake bread')
    const edit = async (text: string): Promise<string> => { await h()['chat.edit']({ sessionId: s.id, messageId: messages(s.id)[0]!.id, text }); await idle(s.id); return service.sessions.get(s.id).title }
    expect(await edit('How do I bake cake')).toBe('How do I bake cake'); expect(await edit('Pizza')).toBe('Pizza')
    service.sessions.update(s.id, { title: 'Baking' }); expect(await edit('Bread again')).toBe('Baking')
  })
  it('takes the files along that stay, and the model no longer finds the others', async () => {
    const s = await chat(), a = await upload(s.id, 'eggs.txt', 'TENEGGS'), b = await upload(s.id, 'milk.txt', 'TWOMILKS')
    await h()['chat.send']({ sessionId: s.id, text: 'Look', files: [a.id, b.id] }); await idle(s.id)
    await h()['chat.edit']({ sessionId: s.id, messageId: messages(s.id)[0]!.id, text: plan([['read_document', { file: 'milk.txt' }], ['read_document', { file: 'eggs.txt' }]], 'X'), keep: [a.id] }); await idle(s.id)
    const [asked, answer] = messages(s.id); expect(asked!.files!.map((f) => f.name)).toEqual(['eggs.txt'])
    const [milk, eggs] = answer!.steps![0]!.calls; expect(milk!.output).toContain('no file called milk.txt'); expect(eggs!.output).toContain('TENEGGS')
    // Going back gives the files to the message box, so they can be sent once more. A file of a message that is still there can't.
    const { files } = await h()['sessions.rewind']({ id: s.id, messageId: asked!.id }); expect(files.map((f) => f.id)).toEqual([a.id])
    await h()['chat.send']({ sessionId: s.id, text: 'Again', files: [a.id] }); await idle(s.id); expect(messages(s.id)[0]!.files).toHaveLength(1)
    await expect(h()['chat.send']({ sessionId: s.id, text: 'Twice', files: [a.id] })).rejects.toThrow('can\'t be sent here')
    const other = await chat(); await expect(h()['chat.send']({ sessionId: other.id, text: 'Not mine', files: [b.id] })).rejects.toThrow('can\'t be sent here')
  })
  it('puts files in the folder back first, when the user wants that', async () => {
    const s = await code(); await send(s.id, write('first', 'A'))
    await h()['chat.edit']({ sessionId: s.id, messageId: messages(s.id)[0]!.id, text: plan([['read_file', { path: 'a.txt' }]], 'B'), files: 'undo' }); await idle(s.id)
    expect(file()).toBe('one\ntwo\n'); expect(messages(s.id)[1]!.steps![0]!.calls[0]!.output).toContain('two')
  })
  it('refuses an answer, an empty text, and a message that is gone, and changes nothing', async () => {
    const s = await chat(); past(s.id, 'apples', 'ONE')
    const [q, a] = messages(s.id), was = types(s.id), edit = (messageId: string, text: string): Promise<unknown> => h()['chat.edit']({ sessionId: s.id, messageId, text }) as Promise<unknown>
    past(s.id, 'x', 'y'); await expect(edit(a!.id, 'x')).rejects.toThrow('Only your own'); await expect(edit(q!.id, ' ')).rejects.toThrow('Write a message'); await expect(edit('none', 'x')).rejects.toThrow('no longer there')
    expect(types(s.id)).toEqual([...was, ...was.slice(-3)])
  })
})

describe('a new chat from here', () => {
  it('knows the same as the old one did at that place, and leaves the old one alone', async () => {
    const s = await chat(); service.sessions.update(s.id, { title: 'Fruit', effort: 'high', contextTokens: 16_384 }); past(s.id, 'apples', 'ONE'); past(s.id, 'pears', 'TWO')
    const old = messages(s.id), told: string[] = []; service.onPush((topic, data) => { if (topic === 'event') told.push((data as Push['event']).type) })
    const { session, text } = await h()['sessions.fork']({ id: s.id, messageId: old[1]!.id })
    expect(session).toMatchObject({ title: 'Fruit (2)', effort: 'high', contextTokens: 16_384, kind: 'chat', modelId: 'm1', state: 'idle' }); expect(text).toBe('')
    const now = messages(session.id); expect(now.map((m) => [m.text, m.at])).toEqual(old.slice(0, 2).map((m) => [m.text, m.at])); expect(now[1]!.forked).toEqual({ id: s.id, title: 'Fruit' }); expect(now.some((m) => old.some((o) => o.id === m.id))).toBe(false)
    expect(memory(session.id)).toEqual(memory(s.id).slice(0, 2)); expect(messages(s.id)).toEqual(old)
    // Old answers are no news for a phone.
    expect(told).toEqual(['session.created', 'session.settings', 'session.forked'])
    await send(session.id, 'plums'); expect(messages(session.id).at(-1)!.text).toContain('plums (4 messages'); expect(messages(s.id)).toEqual(old)
    expect((await h()['sessions.search']({ text: 'apples' })).map((f) => f.id).sort()).toEqual([s.id, session.id].sort())
    const third = await h()['sessions.fork']({ id: session.id, messageId: now[1]!.id }); expect(third.session.title).toBe('Fruit (3)')
    await service.close(); service = await start(); expect(service.sessions.list()[0]!.id).toBe(third.session.id); expect(words(third.session.id)).toEqual(['apples', 'ONE'])
  })
  it('begins before a message of the user and gives its words back', async () => {
    const s = await chat(); past(s.id, 'apples', 'ONE'); past(s.id, 'pears', 'TWO')
    const [first, , pears] = messages(s.id)
    const a = await h()['sessions.fork']({ id: s.id, messageId: pears!.id }); expect(a.text).toBe('pears'); expect(words(a.session.id)).toEqual(['apples', 'ONE'])
    const b = await h()['sessions.fork']({ id: s.id, messageId: first!.id }); expect(b.text).toBe('apples'); expect(messages(b.session.id)).toEqual([])
    await send(b.session.id, 'Something else'); expect(service.sessions.get(b.session.id).title).toBe('Something else')
  })
  it('has files, pictures and changes of its own, also when the old one is deleted', async () => {
    const s = await code(), a = await upload(s.id, 'eggs.txt', 'TENEGGS')
    await h()['chat.send']({ sessionId: s.id, text: plan([['read_file', { path: 'a.txt' }]], [['write_file', { path: 'a.txt', text: 'new' }]], 'DONE'), files: [a.id] }); await idle(s.id)
    const picture = service.pictures.keep({ type: 'image/png', data: Buffer.from('PIC') }), shown: EventBody[] = [{ type: 'message.user', messageId: 'u', text: 'q', from: 'window' }, { type: 'answer.started', messageId: 'p', modelId: 'm1', effort: 'low' }, { type: 'answer.step', messageId: 'p', text: '', thinking: '', calls: [{ callId: 'c', tool: 'take_picture', input: '{}' }], stats }, { type: 'tool.done', callId: 'c', ok: true, output: 'ok', picture }, { type: 'answer.done', messageId: 'p', text: 'SEEN', thinking: '', stats }]
    for (const e of shown) service.log.append(s.id, e)
    const { session } = await h()['sessions.fork']({ id: s.id, messageId: 'p' }); await h()['sessions.delete']({ id: s.id })
    const [asked, done, , seen] = messages(session.id), f = asked!.files![0]!
    expect(f.id).not.toBe(a.id); expect(f.id.slice(0, 8)).toBe(a.id.slice(0, 8))
    expect(Buffer.from((await h()['files.read']({ id: f.id, at: 0 })).data, 'base64').toString()).toBe('TENEGGS'); await expect(h()['files.read']({ id: a.id, at: 0 })).rejects.toThrow('no longer there'); expect(existsSync(join(folder, 'files', a.id))).toBe(false)
    const pic = seen!.steps![0]!.calls[0]!.picture!; expect(pic).not.toBe(picture); expect(Buffer.from((await h()['pictures.get']({ id: pic })).data, 'base64').toString()).toBe('PIC')
    expect((await h()['changes.list']({ sessionId: session.id, messageId: done!.id })).map((c) => c.path)).toEqual(['a.txt'])
    expect((await h()['changes.undo']({ sessionId: session.id, messageId: done!.id })).restored).toEqual(['a.txt']); expect(file()).toBe('one\ntwo\n')
    await send(session.id, plan([['read_document', { file: a.id.slice(0, 8) }]], 'OK')); expect(messages(session.id).at(-1)!.steps![0]!.calls[0]!.output).toContain('TENEGGS')
  })
  it('brings back what Undo took away, byte by byte, also after a restart, and leaves what was changed since', async () => {
    const s = await code(), at = (f: string): string | null => (existsSync(join(project, f)) ? readFileSync(join(project, f), 'utf8') : null)
    writeFileSync(join(project, 'b.txt'), 'bee')
    await send(s.id, plan([['read_file', { path: 'a.txt' }], ['read_file', { path: 'b.txt' }]], [['write_file', { path: 'a.txt', text: 'new a' }], ['write_file', { path: 'c.txt', text: 'made' }]], [['write_file', { path: 'b.txt', text: 'new b' }]], 'DONE'))
    const answer = messages(s.id).at(-1)!, ids = { sessionId: s.id, messageId: answer.id }
    await expect(h()['changes.redo'](ids)).rejects.toThrow('nothing to bring back')
    expect((await h()['changes.undo'](ids)).restored).toEqual(['a.txt', 'b.txt', 'c.txt']); expect([at('a.txt'), at('b.txt'), at('c.txt')]).toEqual(['one\ntwo\n', 'bee', null])
    writeFileSync(join(project, 'b.txt'), 'mine since'); await service.close(); service = await start()
    expect(await h()['changes.redo'](ids)).toEqual({ restored: ['a.txt', 'c.txt'], left: [{ path: 'b.txt', why: 'This file was changed again afterwards.' }] })
    expect([at('a.txt'), at('b.txt'), at('c.txt')]).toEqual(['new a', 'mine since', 'made'])
    const now = messages(s.id).at(-1)!
    expect(now.undone).toBeUndefined(); expect(now.back?.left.map((l) => l.path)).toEqual(['b.txt']); expect(memory(s.id).at(-1)).toContain('I brought your changes back')
    await expect(h()['changes.redo'](ids)).rejects.toThrow('nothing to bring back')
    // And it can be taken back again.
    expect((await h()['changes.undo'](ids)).restored).toEqual(['a.txt', 'c.txt']); expect(at('a.txt')).toBe('one\ntwo\n'); expect(messages(s.id).at(-1)!.back).toBeUndefined()
    expect(needsOwner('changes.redo', ids)).toBe(true)
  })
  it('leaves out what the user went back from, and answers that were given again', async () => {
    const s = await chat(); await send(s.id, 'apples'); await h()['chat.again']({ sessionId: s.id }); await idle(s.id); past(s.id, 'pears', 'TWO')
    await h()['sessions.rewind']({ id: s.id, messageId: messages(s.id)[2]!.id })
    const { session } = await h()['sessions.fork']({ id: s.id, messageId: messages(s.id)[1]!.id })
    expect(types(session.id).filter((t) => t !== 'note.told')).toEqual(['session.created', 'session.settings', 'message.user', 'answer.started', 'answer.done', 'session.forked']); expect(words(session.id)).toEqual(words(s.id))
  })
})

it('needs the finger on a phone only when files in a folder are put back', () => {
  for (const m of ['sessions.rewind', 'chat.edit']) { expect(needsOwner(m, {})).toBe(false); expect(needsOwner(m, { files: 'keep' })).toBe(false); expect(needsOwner(m, { files: 'undo' })).toBe(true) }
  expect(needsOwner('sessions.fork', {})).toBe(false); expect(needsOwner('sessions.return', {})).toBe(false)
})
