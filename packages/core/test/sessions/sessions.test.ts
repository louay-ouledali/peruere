import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EventLog } from '../../src/sessions/log.ts'
import type { EventBody } from '@app/shared'
import { changesList, Sessions } from '../../src/sessions/sessions.ts'

let folder: string
let open: EventLog[] = []
const log = (): EventLog => { const l = new EventLog(join(folder, 'log.db')); open.push(l); return l }
const reopen = (): { log: EventLog; sessions: Sessions } => { for (const l of open) l.close(); open = []; const l = log(); return { log: l, sessions: new Sessions(l) } }
const stats = { readTokens: 5, cachedTokens: 0, writtenTokens: 3, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'log-')) })
afterEach(() => { for (const l of open) l.close(); open = []; rmSync(folder, { recursive: true, force: true }) })

describe('sessions', () => {
  it('come back the same after a restart', () => {
    const l = log(), s = new Sessions(l)
    const a = s.create({ kind: 'chat' })
    s.update(a.id, { title: '  Plan a trip ', effort: 'high', contextTokens: 65_536 })
    l.append(a.id, { type: 'message.user', messageId: 'u1', text: 'Hello', from: 'window' })
    l.append(a.id, { type: 'answer.started', messageId: 'a1', modelId: 'm', effort: 'high' })
    l.append(a.id, { type: 'answer.done', messageId: 'a1', text: 'Hi é 中 🙂', thinking: 'hm', stats })
    const before = { list: s.list(), messages: s.messages(a.id) }
    const after = reopen().sessions
    expect(after.list()).toEqual(before.list)
    expect(after.messages(a.id)).toEqual(before.messages)
    expect(after.get(a.id)).toMatchObject({ title: 'Plan a trip', effort: 'high', contextTokens: 65_536, state: 'idle' })
  })
  it('start without reading old output, and still know everything the list shows', () => {
    const l = log(), s = new Sessions(l), a = s.create({ kind: 'work', folder: 'C:/work', modelId: 'm' }), b = s.create({ kind: 'chat' }), gone = s.create({ kind: 'chat' })
    s.update(a.id, { permission: 'free-in-folder' }); s.delete(gone.id)
    l.append(a.id, { type: 'message.user', messageId: 'u1', text: 'Test it', from: 'window' })
    l.append(a.id, { type: 'answer.started', messageId: 'a1', modelId: 'm', effort: 'low' })
    l.append(a.id, { type: 'answer.step', messageId: 'a1', text: '', thinking: '', calls: [{ callId: 'c1', tool: 'run_command', input: '{}' }], stats })
    l.append(a.id, { type: 'tool.asked', callId: 'c1', messageId: 'a1', tool: 'run_command', input: {}, risk: 'risky', summary: 'npm test', needsYou: true })
    const asked = s.get(a.id).state
    l.append(a.id, { type: 'tool.answered', callId: 'c1', decision: 'once', by: 'user' })
    l.append(a.id, { type: 'tool.done', callId: 'c1', ok: true, output: 'x'.repeat(50_000) })
    l.append(a.id, { type: 'answer.done', messageId: 'a1', text: 'Works', thinking: '', stats })
    const before = structuredClone(s.list())
    expect(asked).toBe('needs-you')
    const again = reopen()
    expect(again.sessions.list()).toEqual(before)
    expect(again.sessions.list().map((x) => x.id).sort()).toEqual([a.id, b.id].sort())
    // The output is neither read nor handed on.
    const seen = [...again.log.outline(['tool.done', 'session.created'], ['session.created'])]
    expect(seen.map((e) => e.type)).toEqual(['session.created', 'session.created', 'tool.done'])
    expect(seen[0]).toMatchObject({ kind: 'work', folder: 'C:/work', sessionId: a.id }); expect(seen[2]).not.toHaveProperty('output')
  })
  it('say which events change the list, and no other event does', () => {
    const l = log(), s = new Sessions(l), a = s.create({ kind: 'chat' }).id, wrong: string[] = []
    const all: EventBody[] = [
      { type: 'session.renamed', title: 'New' }, { type: 'session.settings', effort: 'high' }, { type: 'message.user', messageId: 'u', text: 'x', from: 'window' }, { type: 'answer.started', messageId: 'a', modelId: 'm', effort: 'low' },
      { type: 'answer.step', messageId: 'a', text: '', thinking: '', calls: [], stats }, { type: 'tool.asked', callId: 'c', messageId: 'a', tool: 'read_file', input: {}, risk: 'read', summary: '' }, { type: 'tool.done', callId: 'c', ok: true, output: '' },
      { type: 'tool.asked', callId: 'd', messageId: 'a', tool: 'run_command', input: {}, risk: 'risky', summary: '', needsYou: true }, { type: 'tool.answered', callId: 'd', decision: 'no', by: 'user' }, { type: 'tool.saved', callId: 'd', before: 'x' },
      { type: 'answer.changed', messageId: 'a', files: [] }, { type: 'session.notes', messageId: 'a', step: 0, text: 'n', kept: 1 }, { type: 'answer.done', messageId: 'a', text: '', thinking: '', stats }, { type: 'answer.undone', messageId: 'a', restored: [], left: [] },
      { type: 'notes.started', for: 'shorten' }, { type: 'session.shortened', messageId: 'u', text: 'n', stats }, { type: 'notes.ended', how: 'done' }, { type: 'answer.started', messageId: 'b', modelId: 'm', effort: 'low', instead: 'a' }, { type: 'session.begun', messageId: 'c', from: { id: 'x', title: 'y' }, text: 'n', stats },
    ]
    for (const body of all) { const was = JSON.stringify(s.list()), e = l.append(a, body); if (JSON.stringify(s.list()) !== was && !changesList(e)) wrong.push(body.type) }
    expect(wrong).toEqual([])
  })
  it('keep the words of an answer that was cut by a crash', () => {
    const l = log(), a = new Sessions(l).create({ kind: 'chat' })
    l.append(a.id, { type: 'answer.started', messageId: 'a1', modelId: 'm', effort: 'low' })
    l.savePartial(a.id, 'a1', 'Half an ans', 'thought')
    const { sessions, log: again } = reopen()
    expect(sessions.messages(a.id)).toMatchObject([{ state: 'stopped', text: 'Half an ans', thinking: 'thought' }])
    expect(sessions.get(a.id).state).toBe('idle')
    expect(again.partial('a1')).toBeNull()
  })
  it('say so when a crash came before the first word', () => {
    const l = log(), a = new Sessions(l).create({ kind: 'chat' })
    l.append(a.id, { type: 'answer.started', messageId: 'a1', modelId: 'm', effort: 'low' })
    expect(reopen().sessions.messages(a.id)[0]).toMatchObject({ state: 'failed', error: expect.stringMatching(/closed before/) })
  })
  it('leave no words on the disk once deleted', () => {
    const l = log(), s = new Sessions(l), a = s.create({ kind: 'chat' })
    l.append(a.id, { type: 'message.user', messageId: 'u', text: 'VERYSECRETWORDS', from: 'window' })
    s.delete(a.id)
    expect(() => s.get(a.id)).toThrow(/no longer exists/)
    const { sessions } = reopen()
    expect(sessions.list()).toEqual([])
    for (const l2 of open) l2.close()
    open = []
    for (const f of readdirSync(folder)) expect(readFileSync(join(folder, f)).includes('VERYSECRETWORDS')).toBe(false)
  })
  it('number every event, so a phone can ask for what it missed', () => {
    const l = log(), s = new Sessions(l), a = s.create({ kind: 'chat' })
    const last = l.after(0).at(-1)!.seq
    s.update(a.id, { title: 'New' })
    expect(l.after(last).map((e) => e.type)).toEqual(['session.renamed'])
  })
})
