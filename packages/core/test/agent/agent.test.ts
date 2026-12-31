import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { InstalledModel, Message, PermissionLevel, Push, Session, ToolCall } from '@app/shared'
import { applyEvent, checked } from '@app/shared'
import { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { openUndo } from '../../src/undo/index.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

const FAKE = path.join(import.meta.dirname, '..', 'fake-engine.mjs')
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
let base: string, app: string, project: string, service: Service
const file = (name: string): string => path.join(project, name)
const text = (name: string): string => readFileSync(file(name), 'utf8')

async function start(): Promise<Service> {
  const model: InstalledModel = { id: 'm1', specId: 'dense-4b', name: 'Small', files: [{ path: path.join(app, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' }
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => [model], addModels: async () => [model], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null,
    engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder: app, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  const s = new Service({ folder: app, version: '0', shelf, readHardware: async () => LAPTOP, undo: await openUndo(path.join(app, 'undo')), engine: new Engine(app, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })) })
  await s.ready
  return s
}
beforeEach(async () => {
  base = mkdtempSync(path.join(tmpdir(), 'agent-'))
  app = path.join(base, 'app'); project = path.join(base, 'project')
  mkdirSync(app); mkdirSync(project)
  writeFileSync(path.join(app, 'engine.exe'), '')
  writeFileSync(file('a.txt'), 'one\ntwo\n')
  service = await start()
})
afterEach(async () => { await service.close().catch(() => {}); rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

const until = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 600; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 15)) } throw new Error('It took too long.') }
const session = async (permission: PermissionLevel = 'free-in-folder'): Promise<Session> => { const s = await service.handlers['sessions.create']({ kind: 'work', folder: project, modelId: 'm1' }); return service.sessions.update(s.id, { permission }) }
const send = async (s: Session, steps: unknown[]): Promise<string> => (await service.handlers['chat.send']({ sessionId: s.id, text: `do ${JSON.stringify(steps)}` })).messageId
const idle = (s: Session): Promise<void> => until(() => service.sessions.get(s.id).state === 'idle' && !service.chat.working(s.id))
const last = (s: Session): Message => service.sessions.messages(s.id).at(-1)!
const calls = (s: Session): ToolCall[] => last(s).steps?.flatMap((x) => x.calls) ?? []
const asking = async (s: Session): Promise<ToolCall> => { await until(() => service.sessions.get(s.id).state === 'needs-you'); return calls(s).find((c) => c.state === 'asking')! }
const EDIT = ['edit_file', { path: 'a.txt', old_text: 'two', new_text: 'TWO' }]

describe('the agent', () => {
  it('goes on until the check of the user passes, and says how it ended', async () => {
    const s = await session(), check = 'node -e "process.exit(require(\'fs\').readFileSync(\'a.txt\',\'utf8\').includes(\'TWO\')?0:1)"', go = (steps: unknown[], rounds = 3) => service.handlers['chat.send']({ sessionId: s.id, text: `do ${JSON.stringify(steps)}`, until: { check, rounds, minutes: 5 } })
    await go([[EDIT], 'Done.']); await idle(s); expect(last(s).until).toMatchObject({ end: 'right', round: 1 }); expect(calls(s).at(-1)).toMatchObject({ tool: 'run_command', state: 'done' })
    writeFileSync(file('a.txt'), 'one\n'); await go(['Done.'], 1); await idle(s); expect(last(s)).toMatchObject({ state: 'done', until: { end: 'rounds', round: 1 } })
    service.sessions.update(s.id, { permission: 'read-only' }); await expect(go(['x'])).rejects.toThrow('nothing may be run')
  })
  it('reads, changes, runs, and tells the model what came out', async () => {
    const s = await session()
    let messages: Message[] = []
    service.onPush((topic, data) => { if (topic === 'event') messages = applyEvent(messages, data as Push['event']) })
    await send(s, [[['read_file', { path: 'a.txt' }], ['list_files', {}]], [EDIT], [['run_command', { command: 'node -e "console.log(6*7)"' }]], 'RESULTS'])
    await idle(s)
    const m = last(s)
    const results = JSON.parse(m.text) as string[]
    expect(results[0]).toBe('1\tone\n2\ttwo')
    expect(results[1]).toBe('a.txt')
    expect(results[2]).toMatch(/^Changed\. It now reads:\n1\tone\n2\tTWO$/)
    expect(results[3]).toBe('42')
    expect(text('a.txt')).toBe('one\nTWO\n')
    expect(m.steps).toHaveLength(3)
    expect(m.steps![0]!.thinking).toBe('I will use a tool.')
    expect(calls(s).map((c) => [c.summary, c.state])).toEqual([['Read a.txt', 'done'], ['Look through the folder', 'done'], ['Change a.txt', 'done'], ['Run node -e "console.log(6*7)"', 'done']])
    expect(m.changes).toEqual([{ path: 'a.txt', kind: 'changed', addedLines: 1, removedLines: 1 }])
    expect((await service.handlers['sessions.context']({ id: s.id }))!.parts).toMatchObject({ instructions: expect.any(Number), files: expect.any(Number), commands: expect.any(Number) })
    // The window builds the same picture from the live events.
    expect(messages).toEqual(service.sessions.messages(s.id))
  })
  it('undoes its changes with one click, but never what the user changed meanwhile', async () => {
    const s = await session('ask-always')
    writeFileSync(file('gone.txt'), 'keep me')
    const id = await send(s, [[EDIT], [['write_file', { path: 'new/b.txt', text: 'hello' }]], [['run_command', { command: 'rm gone.txt' }]], 'Done.'])
    for (let i = 0; i < 3; i++) {
      const c = await asking(s)
      if (i === 2) writeFileSync(file('mine.txt'), 'by the user')
      await service.handlers['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'once' })
      await until(() => calls(s).find((x) => x.id === c.id)!.state !== 'running')
    }
    await idle(s)
    expect(last(s).changes!.map((c) => [c.path, c.kind])).toEqual([['a.txt', 'changed'], ['gone.txt', 'deleted'], ['new/b.txt', 'added']])
    expect((await service.handlers['changes.list']({ sessionId: s.id, messageId: id }))[0]!.diff).toContain('+TWO')
    writeFileSync(file('new/b.txt'), 'the user went on here')
    const r = await service.handlers['changes.undo']({ sessionId: s.id, messageId: id })
    expect(r.restored).toEqual(['a.txt', 'gone.txt'])
    expect(r.left.map((l) => l.path)).toEqual(['new/b.txt'])
    expect([text('a.txt'), text('gone.txt'), text('mine.txt'), text('new/b.txt')]).toEqual(['one\ntwo\n', 'keep me', 'by the user', 'the user went on here'])
    expect(last(s).undone).toEqual(r)
  })
  it('asks, goes on after a no, and passes on the reason', async () => {
    const s = await session('ask-always')
    await send(s, [[EDIT], 'RESULTS'])
    const c = await asking(s)
    expect(c).toMatchObject({ summary: 'Change a.txt', risk: 'change' })
    expect(text('a.txt')).toBe('one\ntwo\n')
    await service.handlers['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'no', note: 'Use three.' })
    await idle(s)
    expect(last(s).text).toMatch(/The user said no, and wrote: Use three\./)
    expect(calls(s)[0]!.state).toBe('refused')
    expect(text('a.txt')).toBe('one\ntwo\n')
    expect(() => service.chat.decide(s.id, c.id, 'once')).toThrow(/no longer open/)
  })
  it('remembers "always" for this folder and this command only, and forgets it on request', async () => {
    const s = await session('ask-risky')
    writeFileSync(file('package.json'), '{"scripts":{"hi":"node -e 1","other":"node -e 2"}}')
    const HI = ['run_command', { command: 'npm run hi' }]
    await send(s, [[HI], [HI], [['run_command', { command: 'npm run other' }]], 'Done.'])
    const c = await asking(s)
    expect(c.always).toEqual(['npm run hi'])
    await service.handlers['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'always' })
    await until(() => calls(s).some((x) => x.summary === 'Run npm run other' && x.state === 'asking'))
    expect(calls(s).filter((x) => x.state === 'done')).toHaveLength(2)
    service.chat.stop(s.id)
    await idle(s)
    const [rule] = await service.handlers['permissions.list'](undefined)
    expect(rule!.key).toBe('npm run hi')
    await service.handlers['permissions.forget'](rule!)
    expect(await service.handlers['permissions.list'](undefined)).toEqual([])
  })
  it('never offers "always" for what must be asked each time', async () => {
    const s = await session('free-in-folder')
    // The first call is held back for one more look, the second one is shown to the user.
    const push = [['run_command', { command: 'git push --force' }]]
    await send(s, [push, push, 'Done.'])
    const c = await asking(s)
    expect(calls(s)[0]).toMatchObject({ held: true, state: 'stopped' })
    expect(c.always).toBeUndefined()
    expect(c.account).toMatchObject({ deed: 'publish', final: true, model: { class: 'new' } })
    await expect((async () => service.handlers['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'always' }))()).rejects.toThrow(/every time/)
    service.chat.stop(s.id)
    await idle(s)
  })
  it('changes nothing in a session that may only read', async () => {
    const s = await session('read-only')
    await send(s, [[EDIT, ['run_command', { command: 'node -e 1' }], ['read_file', { path: 'a.txt' }]], 'Done.'])
    await idle(s)
    expect(calls(s).map((c) => c.state)).toEqual(['refused', 'refused', 'done'])
    expect(text('a.txt')).toBe('one\ntwo\n')
  })
  it('stops in the middle of a command, and what it changed can still be undone', async () => {
    const s = await session()
    const id = await send(s, [[['run_command', { command: `node -e "require('fs').writeFileSync('half.txt','x');setInterval(()=>{},1000)"` }], EDIT], 'Done.'])
    await until(() => existsSync(file('half.txt')))
    service.chat.stop(s.id)
    await idle(s)
    expect(last(s).state).toBe('stopped')
    expect(calls(s).map((c) => c.state)).toEqual(['done', 'stopped'])
    expect(text('a.txt')).toBe('one\ntwo\n')
    expect((await service.handlers['changes.undo']({ sessionId: s.id, messageId: id })).restored).toEqual(['half.txt'])
    expect(existsSync(file('half.txt'))).toBe(false)
  })
  it('goes on after a crash: the steps are there, the cut one is named, and its changes can be undone', async () => {
    const s = await session()
    const id = await send(s, [[EDIT], [['run_command', { command: `node -e "require('fs').writeFileSync('half.txt','x');setInterval(()=>{},1000)"` }]], 'Done.'])
    await until(() => existsSync(file('half.txt')))
    // A copy of the app's folder in this moment is what a power cut leaves behind.
    const { cpSync } = await import('node:fs')
    const copy = path.join(base, 'after-crash')
    service.log.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    cpSync(app, copy, { recursive: true })
    service.chat.stop(s.id); await idle(s); await service.close()
    app = copy
    service = await start()
    const m = last(s)
    expect(m.state).toBe('stopped')
    expect(calls(s).map((c) => c.state)).toEqual(['done', 'failed'])
    expect(calls(s)[1]!.output).toMatch(/The app closed while this ran/)
    expect(service.sessions.get(s.id).state).toBe('idle')
    expect((await service.handlers['changes.undo']({ sessionId: s.id, messageId: id })).restored).toEqual(['a.txt', 'half.txt'])
    await send(s, ['Back again.'])
    await idle(s)
    expect(last(s).text).toBe('Back again.')
  })
  it('works through a job that is larger than the window', async () => {
    const s = await session()
    service.sessions.update(s.id, { contextTokens: 8_192 })
    for (let i = 0; i < 14; i++) writeFileSync(file(`f${i}.txt`), `${'word '.repeat(190)}\n`.repeat(6))
    await send(s, [...Array.from({ length: 14 }, (_, i) => [['read_file', { path: `f${i}.txt` }]]), [EDIT], 'All read.'])
    await idle(s)
    expect(last(s)).toMatchObject({ state: 'done', text: 'All read.' })
    expect(text('a.txt')).toBe('one\nTWO\n')
    expect(service.chat.use(s.id)!.used).toBeLessThan(8_192)
  })
  it('stops itself when it does the same thing over and over', async () => {
    const s = await session()
    await send(s, Array.from({ length: 30 }, () => [['read_file', { path: 'a.txt' }]]))
    await idle(s)
    expect(last(s).steps!.length).toBe(5)
    expect(last(s)).toMatchObject({ state: 'done', ended: 'stuck' })
  })
  it('sends a claim without a deed back once, and only once', async () => {
    const s = await session()
    await send(s, ['I created the file b.txt for you.'])
    await idle(s)
    const m = last(s)
    expect(m.state).toBe('done'); expect(existsSync(file('b.txt'))).toBe(false)
    expect(service.sessions.messages(s.id).filter((x) => x.role === 'assistant')).toHaveLength(1)
  })
  it('notices that a test keeps failing in the same way, and says so whatever the model claims', async () => {
    const s = await session()
    const run = ['run_command', { command: 'node -e "console.log(Date.now());process.exit(1)"' }]
    // The changes differ each time, only the failure stays the same.
    await send(s, Array.from({ length: 12 }, (_, i) => [['write_file', { path: `try${i}.txt`, text: 'x' }], run]))
    await idle(s)
    const m = last(s)
    expect(m.steps!.length).toBe(5)
    expect(m.ended).toBe('stuck')
    const outputs = calls(s).filter((c) => c.tool === 'run_command').map((c) => c.output)
    expect(outputs[0]).not.toContain('The same failure')
    expect(outputs[1]).toContain('The same failure, now 2 times.')
    // The fake engine repeats what it was asked last, so this is what the model was told before its closing words.
    expect(m.text).toContain('Your last command failed: node -e')
    expect(m.text).toContain('the app stopped you')
    expect(checked(m)).toMatchObject({ failed: expect.stringContaining('process.exit(1)'), open: false })
  })
  it('knows what was not checked', async () => {
    const s = await session()
    const good = ['run_command', { command: 'node -e "0"' }], bad = ['run_command', { command: 'node -e "process.exit(2)"' }]
    const after = async (steps: unknown[]): Promise<unknown> => { await send(s, [...steps, 'All is well.']); await idle(s); return checked(last(s)) }
    expect(await after([[EDIT], [good]])).toEqual({ failed: null, open: false })
    expect(await after([[good], [['write_file', { path: 'b.js', text: 'x' }]]])).toEqual({ failed: null, open: true })
    // Nothing can be run after a change of words, only after one of a list that a program reads.
    expect(await after([[good], [['write_file', { path: 'plan.md', text: 'x' }], ['write_file', { path: 'b.txt', text: 'x' }]]])).toEqual({ failed: null, open: false })
    expect(await after([[good], [['write_file', { path: 'requirements.txt', text: 'x' }]]])).toEqual({ failed: null, open: true })
    expect(await after([[bad], [['write_file', { path: 'c.js', text: 'x' }]]])).toEqual({ failed: 'node -e "process.exit(2)"', open: true })
    expect(await after([[bad], [good], [['read_file', { path: 'a.txt' }]]])).toEqual({ failed: null, open: false })
    expect(last(s).ended).toBeUndefined()
  })
  it('tells the model about calls that make no sense, and goes on', async () => {
    const s = await session()
    await send(s, [[['fly', {}], ['read_file', '{"path": "a.tx'], ['read_file', { path: 'nothing.txt' }], ['edit_file', { path: 'a.txt', old_text: 'x', new_text: 'y' }]], 'RESULTS'])
    await idle(s)
    const r = JSON.parse(last(s).text) as string[]
    expect(r[0]).toMatch(/no tool called fly/)
    expect(r[1]).toMatch(/not complete/)
    expect(r[2]).toMatch(/not found/)
    expect(r[3]).toMatch(/not found in the file/)
  })
  it('asks a helper that can look but not touch', async () => {
    const s = await session()
    const task = `do ${JSON.stringify([[['read_file', { path: 'a.txt' }]], [EDIT, ['read_file', { path: '../secret.txt' }]], 'RESULTS'])}`
    await send(s, [[['ask_helper', { task }]], 'RESULTS'])
    await idle(s)
    const [answer] = JSON.parse(last(s).text) as string[]
    const seen = JSON.parse(answer!) as string[]
    expect(seen[0]).toBe('1\tone\n2\ttwo')
    expect(seen[1]).toMatch(/only use/)
    expect(seen[2]).toMatch(/may not open/)
    expect(text('a.txt')).toBe('one\ntwo\n')
  })
  it('lets a chat answer while it waits for the user, and keeps two sessions out of one folder', async () => {
    const s = await session('ask-always')
    await send(s, [[EDIT], 'Done.'])
    const c = await asking(s)
    const chat = await service.handlers['sessions.create']({ kind: 'chat', modelId: 'm1' })
    await service.handlers['chat.send']({ sessionId: chat.id, text: 'hello' })
    await idle(chat)
    expect(last(chat).state).toBe('done')
    const other = await session()
    await expect(send(other, ['x'])).rejects.toThrow(/Another chat is working in this folder/)
    await expect((async () => service.handlers['changes.undo']({ sessionId: s.id, messageId: last(s).id }))()).rejects.toThrow(/still working/)
    await service.handlers['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'once' })
    await idle(s)
    await send(other, ['Now it is free.'])
    await idle(other)
  })
  it('leaves nothing behind when its session is deleted while it works', async () => {
    const s = await session()
    await send(s, [[['run_command', { command: 'node -e "setInterval(()=>{},1000)"' }]], 'Done.'])
    await until(() => calls(s)[0]?.state === 'running')
    await service.handlers['sessions.delete']({ id: s.id })
    await until(() => !service.chat.busy)
    expect(service.log.ofSession(s.id).map((e) => e.type)).toEqual(['session.deleted'])
  })
  it('starts careful for somebody who does not program, and as last time in a known folder', async () => {
    service.preferences.set({ level: 'vibe' })
    const a = await service.handlers['sessions.create']({ kind: 'work', folder: project, modelId: 'm1' })
    expect(a.permission).toBe('ask-always')
    await service.handlers['sessions.update']({ id: a.id, permission: 'free-in-folder' })
    expect((await service.handlers['sessions.create']({ kind: 'work', folder: project, modelId: 'm1' })).permission).toBe('free-in-folder')
    await expect((async () => service.handlers['sessions.create']({ kind: 'work', folder: app }))()).rejects.toThrow(/own data/)
  })
})
describe('the question', () => {
  it('does not offer "always" to somebody who wants to be asked every time', async () => {
    const s = await session('ask-always')
    await send(s, [[['run_command', { command: 'npm test' }]], 'Done.'])
    expect((await asking(s)).always).toBeUndefined()
    service.chat.stop(s.id)
    await idle(s)
  })
})
describe('the line for the user', () => {
  it('writes a path as short as it can be, and whole when it is somewhere else', async () => {
    const s = await session('ask-risky')
    const outside = path.join(base, 'other.txt')
    writeFileSync(outside, 'x')
    await send(s, [[['read_file', { path: file('a.txt') }], ['list_files', { path: project }]], [['write_file', { path: outside, text: 'y' }]], 'Done.'])
    expect((await asking(s)).summary).toBe(`Write ${outside}`)
    expect(calls(s).map((c) => c.summary)).toEqual(['Read a.txt', 'Look through the folder', `Write ${outside}`])
    service.chat.stop(s.id)
    await idle(s)
    expect(readFileSync(outside, 'utf8')).toBe('x')
  })
})
