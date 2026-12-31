import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyEvent, type AppEvent, type EventBody, type Message, type Session } from '@app/shared'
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
beforeEach(async () => { base = mkdtempSync(join(tmpdir(), 'ring-')); folder = join(base, 'app'); project = join(base, 'project'); mkdirSync(folder); mkdirSync(project); writeFileSync(join(folder, 'engine.exe'), ''); writeFileSync(join(project, 'a.txt'), 'one\ntwo\n'); service = await start() })
afterEach(async () => { await service.close().catch(() => {}); rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

const until = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 600; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 15)) } throw new Error('It took too long.') }
const idle = (id: string): Promise<void> => until(() => service.sessions.get(id).state === 'idle' && !service.chat.working(id))
const messages = (id: string): Message[] => service.sessions.messages(id)
const types = (id: string): string[] => service.log.ofSession(id).map((e) => e.type)
const chat = (): Promise<Session> => Promise.resolve(service.sessions.create({ kind: 'chat', modelId: 'm1' }))
const code = async (): Promise<Session> => { const s = await service.handlers['sessions.create']({ kind: 'work', folder: project, modelId: 'm1' }); return service.sessions.update(s.id, { permission: 'free-in-folder' }) }
const send = async (id: string, text: string): Promise<void> => { await service.handlers['chat.send']({ sessionId: id, text }); await idle(id) }
const again = async (id: string): Promise<void> => { await service.handlers['chat.again']({ sessionId: id }); await idle(id) }
let n = 0
/** An exchange from earlier, without asking the model. */
const past = (id: string, q: string, a: string): void => {
  const k = ++n
  service.log.append(id, { type: 'message.user', messageId: `u${k}`, text: q, from: 'window' }); service.log.append(id, { type: 'answer.started', messageId: `a${k}`, modelId: 'm1', effort: 'low' }); service.log.append(id, { type: 'answer.done', messageId: `a${k}`, text: a, thinking: '', stats })
}
const long = (word: string): string => `${word} `.repeat(800)
const memory = (id: string): string[] => pieces(service.log.ofSession(id), '', new Map()).map((p) => p.turn.content)
/** What the model got to read for its notes. */
const read = (): string => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.log')).map((f) => readFileSync(join(folder, f), 'utf8')).join('\n')

describe('answer again', () => {
  it('puts a new answer in the place of the old one, for the user, the model, the search and after a restart', async () => {
    const s = await chat()
    let live: Message[] = []
    service.onPush((topic, data) => { if (topic === 'event') live = applyEvent(live, data as AppEvent) })
    await send(s.id, 'Hello there'); past(s.id, 'And now?', 'OLDANSWER')
    expect(await service.handlers['sessions.search']({ text: 'oldanswer' })).toHaveLength(1)
    await again(s.id)
    const all = messages(s.id)
    expect(all.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
    // Instructions and three messages: the old answer was not among what the model read.
    expect(all[3]).toMatchObject({ state: 'done', text: expect.stringContaining('And now? (4 messages') })
    expect(JSON.stringify(all)).not.toContain('OLDANSWER'); expect(memory(s.id).join()).not.toContain('OLDANSWER'); expect(live).toEqual(all)
    expect(await service.handlers['sessions.search']({ text: 'oldanswer' })).toEqual([])
    await again(s.id); expect(messages(s.id)).toHaveLength(4)
    const kept = messages(s.id); await service.close(); service = await start()
    expect(messages(s.id)).toEqual(kept); expect(await service.handlers['sessions.search']({ text: 'oldanswer' })).toEqual([])
  })
  it('brings an earlier answer back, for the user, the model, the search and after a restart', async () => {
    const s = await chat(), pick = (was: string): unknown => service.handlers['chat.pick']({ sessionId: s.id, messageId: messages(s.id).at(-1)!.id, was }); past(s.id, 'And now?', 'OLDANSWER'); await again(s.id)
    const second = messages(s.id).at(-1)!, ids = second.versions!.ids; expect([ids.length, second.versions!.at]).toEqual([2, 1])
    await pick(ids[0]!); expect(messages(s.id)).toHaveLength(2); expect(messages(s.id).at(-1)).toMatchObject({ text: 'OLDANSWER', state: 'done', versions: { ids, at: 0 } })
    expect(memory(s.id).join()).toContain('OLDANSWER'); expect(memory(s.id).join()).not.toContain(second.text); expect(await service.handlers['sessions.search']({ text: 'oldanswer' })).toHaveLength(1); expect(service.sessions.get(s.id).state).toBe('idle')
    const kept = messages(s.id); await service.close(); service = await start(); expect(messages(s.id)).toEqual(kept); expect(service.sessions.get(s.id).state).toBe('idle')
    await pick(ids[1]!); expect(messages(s.id).at(-1)).toMatchObject({ text: second.text, versions: { ids, at: 1 } }); await again(s.id); expect(messages(s.id).at(-1)!.versions).toMatchObject({ at: 2 }); expect(messages(s.id).at(-1)!.versions!.ids.slice(0, 2)).toEqual(ids)
    await expect(async () => pick('nobody')).rejects.toThrow('no longer there'); await send(s.id, 'Go on'); await expect(async () => service.handlers['chat.pick']({ sessionId: s.id, messageId: kept.at(-1)!.id, was: ids[0]! })).rejects.toThrow('Only the last answer')
  })
  it('brings the steps of an earlier answer back with calls of their own', async () => {
    const s = await code(); await send(s.id, `do ${JSON.stringify([[['read_file', { path: 'a.txt' }]], 'READ'])}`); const first = messages(s.id).at(-1)!; await again(s.id)
    await service.handlers['chat.pick']({ sessionId: s.id, messageId: messages(s.id).at(-1)!.id, was: first.id }); const now = messages(s.id).at(-1)!, call = now.steps![0]!.calls[0]!
    expect(call).toMatchObject({ ...first.steps![0]!.calls[0]!, id: call.id }); expect(call.id).not.toBe(first.steps![0]!.calls[0]!.id); expect(call.output).toContain('two'); expect(service.chat.fork(s.id, now.id).session.id).toBeTruthy()
  })
  it('works after an error and after a stop, and says when there is nothing to answer', async () => {
    const s = await chat()
    await expect(service.handlers['chat.again']({ sessionId: s.id })).rejects.toThrow('no message to answer')
    service.log.append(s.id, { type: 'message.user', messageId: 'u', text: 'Hi', from: 'window' })
    await again(s.id); expect(messages(s.id)).toHaveLength(2)
    service.log.append(s.id, { type: 'message.user', messageId: 'v', text: 'More', from: 'window' }); service.log.append(s.id, { type: 'answer.started', messageId: 'w', modelId: 'm1', effort: 'low' }); service.log.append(s.id, { type: 'answer.failed', messageId: 'w', text: '', error: 'no' })
    await again(s.id); expect(messages(s.id).map((m) => m.state)).toEqual(['done', 'done', 'done', 'done'])
    await expect(service.handlers['chat.again']({ sessionId: 'gone' })).rejects.toThrow('no longer exists')
  })
  it('answers once when asked twice, and not while an answer is written', async () => {
    const s = await chat(); past(s.id, 'a long one', 'x')
    const both = await Promise.allSettled([1, 2].map(() => service.handlers['chat.again']({ sessionId: s.id })))
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    await expect(service.handlers['sessions.shorten']({ id: s.id })).rejects.toThrow('still answering'); await expect(service.handlers['sessions.fresh']({ id: s.id })).rejects.toThrow('still answering')
    service.chat.stop(s.id); await idle(s.id); expect(messages(s.id)).toHaveLength(2)
  })
  it('refuses when a tool changed something, and not when it only read or the user said no', async () => {
    const s = await code()
    await send(s.id, `do ${JSON.stringify([[['read_file', { path: 'a.txt' }]], 'READ'])}`); await again(s.id)
    expect(messages(s.id)).toHaveLength(2); expect(messages(s.id)[1]!.steps).toHaveLength(1)
    await send(s.id, `do ${JSON.stringify([[['read_file', { path: 'a.txt' }]], [['edit_file', { path: 'a.txt', old_text: 'two', new_text: 'TWO' }]], 'CHANGED'])}`)
    expect(readFileSync(join(project, 'a.txt'), 'utf8')).toContain('TWO')
    const before = types(s.id)
    await expect(service.handlers['chat.again']({ sessionId: s.id })).rejects.toThrow('did more than read'); expect(types(s.id)).toEqual(before)
    service.sessions.update(s.id, { permission: 'ask-always' })
    await service.handlers['chat.send']({ sessionId: s.id, text: `do ${JSON.stringify([[['run_command', { command: 'rm a.txt' }]], 'LEFT'])}` })
    await until(() => service.sessions.get(s.id).state === 'needs-you')
    const call = messages(s.id).at(-1)!.steps![0]!.calls[0]!
    await service.handlers['tools.answer']({ sessionId: s.id, callId: call.id, decision: 'no' }); await idle(s.id)
    await service.handlers['chat.again']({ sessionId: s.id }); await until(() => service.sessions.get(s.id).state === 'needs-you')
    // Stopped at the question: it never ran either.
    service.chat.stop(s.id); await idle(s.id)
    await service.handlers['chat.again']({ sessionId: s.id }); service.chat.stop(s.id); await idle(s.id)
  })
  it('counts a proposal to a teammate as something that can\'t be done twice', async () => {
    const s = await chat(); service.log.append(s.id, { type: 'message.user', messageId: 'u', text: 'x', from: 'window' })
    const all: EventBody[] = [{ type: 'answer.started', messageId: 'a', modelId: 'm1', effort: 'low' }, { type: 'answer.step', messageId: 'a', text: '', thinking: '', calls: [{ callId: 'c', tool: 'team_propose', input: '{}' }], stats }, { type: 'tool.asked', callId: 'c', messageId: 'a', tool: 'team_propose', input: {}, risk: 'read', summary: '' }, { type: 'tool.done', callId: 'c', ok: true, output: 'sent' }, { type: 'answer.done', messageId: 'a', text: 'ok', thinking: '', stats }]
    for (const e of all) service.log.append(s.id, e)
    await expect(service.handlers['chat.again']({ sessionId: s.id })).rejects.toThrow('did more than read')
  })
  it('sends the files of the message along once more', async () => {
    const s = await chat(), data = Buffer.from('MILKANDEGGS')
    const { id } = await service.handlers['files.begin']({ sessionId: s.id, name: 'list.txt', bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') })
    await service.handlers['files.piece']({ id, at: 0, data: data.toString('base64') }); await service.handlers['files.end']({ id })
    await service.handlers['chat.send']({ sessionId: s.id, text: 'What is on it?', files: [id] }); await idle(s.id)
    const first = messages(s.id); await again(s.id); const second = messages(s.id)
    expect(second[0]).toEqual(first[0]); expect(second[0]!.files).toHaveLength(1); expect(second[1]!.stats!.readTokens).toBe(first[1]!.stats!.readTokens)
  })
  it('keeps one answer after a crash right behind the event', async () => {
    const s = await chat(); past(s.id, 'Hello', 'OLDANSWER')
    service.log.append(s.id, { type: 'answer.started', messageId: 'new', modelId: 'm1', effort: 'low', instead: messages(s.id)[1]!.id })
    await service.close(); service = await start()
    expect(messages(s.id)).toMatchObject([{ role: 'user' }, { id: 'new', state: 'failed', error: expect.stringContaining('closed before') }])
    await again(s.id); expect(messages(s.id)).toMatchObject([{ role: 'user' }, { state: 'done' }])
  })
  it('drops notes and output that belong to the old answer', () => {
    const e = (seq: number, body: EventBody): AppEvent => ({ ...body, seq, sessionId: 's', at: '2026-12-26T10:00:00' })
    const list = [
      e(1, { type: 'message.user', messageId: 'u', text: 'q', from: 'window' }), e(2, { type: 'answer.started', messageId: 'a', modelId: 'm', effort: 'low' }), e(3, { type: 'answer.step', messageId: 'a', text: 'T1', thinking: '', calls: [{ callId: 'c', tool: 'read_file', input: '{}' }], stats }), e(4, { type: 'tool.done', callId: 'c', ok: true, output: 'OUT' }),
      e(5, { type: 'session.notes', messageId: 'a', step: 1, text: 'N', kept: 1 }), e(6, { type: 'answer.done', messageId: 'a', text: 'A', thinking: '', stats }), e(7, { type: 'answer.started', messageId: 'b', modelId: 'm', effort: 'low', instead: 'a' }), e(8, { type: 'answer.done', messageId: 'b', text: 'B', thinking: '', stats }),
    ]
    expect(pieces(list, 'x', new Map()).map((p) => p.turn.content)).toEqual(['(Today is Saturday, 26 December 2026.)\nq', 'B'])
  })
})

describe('shorten now', () => {
  it('writes notes about the older part and keeps the last exchange whole', async () => {
    const s = await chat(); past(s.id, long('apples'), 'ANSWERONE'); await send(s.id, 'LASTQUESTION')
    const before = messages(s.id), was = await service.handlers['sessions.context']({ id: s.id }), states: string[] = []
    service.onPush((topic, data) => { if (topic === 'sessions') states.push((data as Session[])[0]!.state) })
    await service.handlers['sessions.shorten']({ id: s.id })
    expect(states[0]).toBe('answering'); expect(service.sessions.get(s.id).state).toBe('idle')
    expect(memory(s.id)).toEqual([expect.stringMatching(/^Your own notes[^]*NOTES: keep going\.$/), expect.stringContaining('LASTQUESTION'), expect.stringContaining('You said')])
    // The user still sees everything, and where the memory begins.
    expect(messages(s.id).map(({ shortened: _, ...m }) => m)).toEqual(before)
    expect(messages(s.id)[2]!.shortened).toMatchObject({ text: 'NOTES: keep going.', stats: { writtenTokens: 3 } })
    const now = (await service.handlers['sessions.context']({ id: s.id }))!
    expect(now.used).toBeLessThan(was!.used); expect(now.parts.instructions).toBe(was!.parts.instructions); expect(Object.values(now.parts).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(now.used + 3)
    // The notes are about the older part only.
    await until(() => read().includes('apples')); expect(read()).not.toMatch(/NOTES FOR.*LASTQUESTION/)
    await send(s.id, 'next'); expect(messages(s.id).at(-1)!.text).toContain('next (4 messages')
    const kept = memory(s.id); await service.close(); service = await start(); expect(memory(s.id)).toEqual(kept)
  })
  it('goes well with an answer given again afterwards', async () => {
    const s = await code(); past(s.id, long('apples'), 'ONE')
    await send(s.id, `do ${JSON.stringify([[['read_file', { path: 'a.txt' }]], [['list_files', {}]], 'LAST'])}`)
    await service.handlers['sessions.shorten']({ id: s.id }); await again(s.id)
    const roles = pieces(service.log.ofSession(s.id), '', new Map()).map((p) => p.turn.role)
    expect(roles).toEqual(['user', 'user', 'assistant', 'tool', 'assistant', 'tool', 'assistant']); expect(messages(s.id)[2]!.shortened).toBeDefined()
  })
  it('says when there is too little, also a second time', async () => {
    const s = await chat()
    await expect(service.handlers['sessions.shorten']({ id: s.id })).rejects.toThrow('too little')
    past(s.id, 'short', 'short'); past(s.id, long('only'), long('last'))
    await expect(service.handlers['sessions.shorten']({ id: s.id })).rejects.toThrow('too little')
    past(s.id, 'x', 'y'); await service.handlers['sessions.shorten']({ id: s.id })
    await expect(service.handlers['sessions.shorten']({ id: s.id })).rejects.toThrow('too little')
    expect(types(s.id).filter((t) => t === 'notes.started')).toHaveLength(1)
  })
  it.each([['empty notes', /wrote no notes/], ['endless notes', /longer than/], ['notes crash', /./]])('leaves everything as it was with %s', async (word, why) => {
    const s = await chat(); past(s.id, `${word} ${long('apples')}`, 'a'); past(s.id, 'q', 'b')
    const was = [memory(s.id), messages(s.id)]
    await expect(service.handlers['sessions.shorten']({ id: s.id })).rejects.toThrow(why)
    expect([memory(s.id), messages(s.id)]).toEqual(was); expect(service.sessions.get(s.id).state).toBe('idle'); expect(service.chat.busy).toBe(false)
    // A new session is worth having with long notes too. Without any, none stays behind.
    if (word === 'endless notes') return
    await expect(service.handlers['sessions.fresh']({ id: s.id })).rejects.toThrow(why); expect(service.sessions.list()).toHaveLength(1); expect(service.sessions.get(s.id).state).toBe('idle')
  })
  it('stops in the middle, and nothing has changed', async () => {
    const s = await chat(); past(s.id, `slow notes ${long('apples')}`, 'a'); past(s.id, 'q', 'b')
    const was = [memory(s.id), messages(s.id)], going = service.handlers['sessions.shorten']({ id: s.id })
    await until(() => read().includes('NOTES FOR')); expect(service.sessions.get(s.id).state).toBe('answering'); await expect(service.handlers['chat.send']({ sessionId: s.id, text: 'x' })).rejects.toThrow('still answering')
    await service.handlers['chat.stop']({ sessionId: s.id }); await going
    expect([memory(s.id), messages(s.id)]).toEqual(was); expect(service.sessions.get(s.id).state).toBe('idle'); expect(service.log.ofSession(s.id).at(-1)).toMatchObject({ type: 'notes.ended', how: 'stopped' })
    await send(s.id, 'go on'); expect(messages(s.id).at(-1)!.state).toBe('done')
  })
  it('is as it was after a crash in the middle', async () => {
    const s = await chat(); past(s.id, long('apples'), 'a'); past(s.id, 'q', 'b'); const was = memory(s.id)
    service.log.append(s.id, { type: 'notes.started', for: 'shorten' }); await service.close(); service = await start()
    expect(service.sessions.get(s.id).state).toBe('idle'); expect(types(s.id).at(-1)).toBe('notes.ended'); expect(memory(s.id)).toEqual(was)
    await service.close(); service = await start(); expect(types(s.id).filter((t) => t === 'notes.ended')).toHaveLength(1)
  })
  it('leaves no trace when the session is deleted meanwhile', async () => {
    for (const method of ['sessions.shorten', 'sessions.fresh'] as const) {
      const s = await chat(); past(s.id, `slow notes ${long('apples')}`, 'a'); past(s.id, 'q', 'b')
      const seen = read().split('NOTES FOR').length, going = Promise.allSettled([service.handlers[method]({ id: s.id })])
      await until(() => read().split('NOTES FOR').length > seen); await service.handlers['sessions.delete']({ id: s.id }); await going
      expect(service.sessions.list()).toEqual([]); expect(types(s.id)).toEqual(['session.deleted'])
    }
  })
})

describe('start fresh', () => {
  it('begins a session like the old one, with notes about it', async () => {
    const s = await code(); service.sessions.update(s.id, { title: 'Repair', effort: 'off', contextTokens: 16_384 }); past(s.id, 'WHATWEDID', 'a')
    const was = types(s.id), made = await service.handlers['sessions.fresh']({ id: s.id }), old = service.sessions.get(s.id)
    expect(made).toMatchObject({ title: 'Repair, continued', kind: 'work', folder: project, modelId: 'm1', effort: 'off', contextTokens: 16_384, permission: 'free-in-folder', state: 'idle' })
    expect(messages(made.id)).toMatchObject([{ role: 'assistant', state: 'done', text: 'NOTES: keep going.', continues: { id: s.id, title: 'Repair' }, stats: { writtenTokens: 3 } }])
    expect(old.state).toBe('idle'); expect(types(s.id)).toEqual([...was, 'notes.started', 'notes.ended']); await until(() => /NOTES FOR.*WHATWEDID/.test(read())) // the engine's log is written a moment after its answer
    await expect(service.handlers['chat.again']({ sessionId: made.id })).rejects.toThrow('no message to answer'); await expect(service.handlers['sessions.fresh']({ id: made.id })).rejects.toThrow('no messages yet')
    await send(made.id, 'go on')
    expect(service.sessions.get(made.id).title).toBe('Repair, continued'); expect(memory(made.id)[0]).toMatch(/chat before this one[^]*NOTES/); expect(messages(made.id).at(-1)!.text).toContain('NOTES: keep going.')
    const twice = await service.handlers['sessions.fresh']({ id: made.id }); expect(twice.title).toBe('Repair, continued')
    const kept = messages(made.id); await service.close(); service = await start(); expect(messages(made.id)).toEqual(kept)
    await service.handlers['sessions.delete']({ id: s.id }); expect(messages(made.id)[0]!.continues!.title).toBe('Repair')
  })
  it('makes no session when there is nothing to take along, or when it is stopped', async () => {
    const s = await chat(); await expect(service.handlers['sessions.fresh']({ id: s.id })).rejects.toThrow('no messages yet')
    past(s.id, 'slow notes', 'a')
    const going = expect(service.handlers['sessions.fresh']({ id: s.id })).rejects.toThrow('Stopped, so no new chat')
    await until(() => read().includes('NOTES FOR')); service.chat.stop(s.id); await going
    expect(service.sessions.list()).toHaveLength(1); expect(service.sessions.get(s.id).state).toBe('idle')
  })
  it('writes all events of the new session or none', () => {
    const count = service.log.after(0).length
    expect(() => service.log.appendAll([['x', { type: 'session.created', title: 'x', kind: 'chat', folder: null, modelId: null }], [null as unknown as string, { type: 'session.deleted' }]])).toThrow()
    expect(service.log.after(0)).toHaveLength(count); expect(service.sessions.has('x')).toBe(false)
  })
})
