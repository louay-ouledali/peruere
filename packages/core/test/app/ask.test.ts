import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Session, ToolCall } from '@app/shared'
import { saidTo } from '../../src/app/tools.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })

const h = (): World['service']['handlers'] => w.service.handlers
const here = async (kind: 'chat' | 'work' = 'chat', folder?: string): Promise<Session> => h()['sessions.create']({ kind, modelId: LIGHT, ...(folder ? { folder } : {}) })
const calls = (id: string): ToolCall[] => w.last(id).steps?.flatMap((x) => x.calls) ?? []
const heard: string[] = []
const plays = (steps: [string, unknown][], end = 'Done.'): void => { w.light = async (s) => { heard.splice(0, heard.length, ...s.results); return steps[s.results.length] ? [steps[s.results.length]!] : end } }
const asking = async (id: string): Promise<ToolCall> => { await w.until(() => w.service.sessions.get(id).state === 'needs-you'); return calls(id).find((c) => c.state === 'asking')! }
const Q = { question: 'For whom is it?', options: [{ label: 'My boss', says: 'Short and formal' }, { label: 'Friends' }] }

describe('a question with choices', () => {
  it('waits for the user, takes a choice and own words, and stays in the chat with its answer', async () => {
    const s = await here(); plays([['ask_user', { questions: [Q, { question: 'What has to be in it?', options: [{ label: 'Prices' }, { label: 'Dates' }], several: true }] }]])
    await h()['chat.send']({ sessionId: s.id, text: 'Write it' }); const c = await asking(s.id)
    expect(c.summary).toBe('For whom is it?'); expect(c.input).toMatchObject({ questions: [Q, { several: true }] })
    await h()['chat.choose']({ sessionId: s.id, callId: c.id, answers: [{ picks: [0] }, { picks: [0, 1], words: 'and a map' }] }); await w.idle(s.id)
    expect(heard[0]).toContain('For whom is it?\n  My boss'); expect(heard[0]).toContain('Prices, Dates; in their own words: "and a map"')
    expect(calls(s.id)[0]).toMatchObject({ state: 'done', answers: [{ picks: [0] }, { picks: [0, 1], words: 'and a map' }] })
  })
  it('can be left to the AI, and is no question any more after that', async () => {
    const s = await here(); plays([['ask_user', { questions: [Q] }]]); await h()['chat.send']({ sessionId: s.id, text: 'Write it' }); const c = await asking(s.id)
    await h()['chat.choose']({ sessionId: s.id, callId: c.id, answers: null }); await w.idle(s.id)
    expect(heard[0]).toContain('leaves this to you'); expect(() => h()['chat.choose']({ sessionId: s.id, callId: c.id, answers: null })).toThrow()
  })
  it('also asks where nothing may be changed, because it settles no right', async () => {
    const s = await here('work', w.project); await h()['sessions.update']({ id: s.id, permission: 'read-only' }); plays([['ask_user', { questions: [Q] }]])
    await h()['chat.send']({ sessionId: s.id, text: 'Look' }); const c = await asking(s.id); await h()['chat.choose']({ sessionId: s.id, callId: c.id, answers: [{ picks: [1] }] }); await w.idle(s.id); expect(heard[0]).toContain('Friends')
  })
  it('gives no yes to anything else', async () => {
    const s = await here('work', w.project); await h()['sessions.update']({ id: s.id, permission: 'ask-always' }); plays([['write_file', { path: 'a.txt', text: 'x' }]])
    await h()['chat.send']({ sessionId: s.id, text: 'Write' }); const c = await asking(s.id)
    expect(() => h()['chat.choose']({ sessionId: s.id, callId: c.id, answers: [{ picks: [0] }] })).toThrow('no longer open'); await h()['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'no' }); await w.idle(s.id)
  })
  it('understands how small models write it: one question alone, answers as plain words, and an "Other" that is not needed', async () => {
    const s = await here(); plays([['ask_user', { question: 'Which colour?', options: ['Red', 'Blue', 'Other'] }]]); await h()['chat.send']({ sessionId: s.id, text: 'Paint it' }); const c = await asking(s.id)
    expect(c.input).toEqual({ questions: [{ question: 'Which colour?', options: [{ label: 'Red' }, { label: 'Blue' }] }] }); await h()['chat.stop']({ sessionId: s.id }); await w.idle(s.id); expect(calls(s.id)[0]!.state).not.toBe('asking')
  })
  it('says for each question what was left open', () => { expect(saidTo([Q, { ...Q, question: 'When?' }], [{ picks: [] }, { picks: [1] }])).toContain('For whom is it?\n  Left to you'); expect(saidTo([Q], [{ picks: [], words: ' ' }])).toContain('leaves this to you') })
})
