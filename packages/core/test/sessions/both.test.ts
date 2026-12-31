import { afterEach, describe, expect, it } from 'vitest'
import type { EventBody, Message } from '@app/shared'
import type { Answer } from '../../src/engine/engine.ts'
import { BothAsked, turnsFor, type BothOptions, type KeptBoth } from '../../src/sessions/both.ts'

const soon = async (): Promise<void> => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)) }
const stats = { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 }, answer = (text: string): Answer => ({ text, thinking: '', calls: [], stats, cut: false })
const two = [{ modelId: 'a', name: 'A', effort: 'low', contextTokens: 8_192 }, { modelId: 'b', name: 'B', effort: 'low', contextTokens: 8_192 }] as const
const open: BothAsked[] = []
afterEach(() => { for (const b of open.splice(0)) b.close() })
const make = (more: Partial<BothOptions> = {}): { b: BothAsked; put: EventBody[]; learned: string[]; kept: () => KeptBoth[]; give: Record<string, (a: Answer) => void>; asked: string[] } => {
  let kept: KeptBoth[] = []
  const put: EventBody[] = [], learned: string[] = [], give: Record<string, (a: Answer) => void> = {}, asked: string[] = []
  const b = new BothAsked({
    read: () => kept, write: (x) => { kept = structuredClone(x) }, onChange: () => {}, has: () => true, messages: () => [], working: () => false, elsewhere: () => false, put: (_, __, e) => { put.push(...e) }, learn: (_, x, y) => { learned.push(x.modelId, y.modelId) },
    ask: (to, _, signal) => { asked.push(to.modelId); return new Promise((ok, no) => { give[to.modelId] = ok; signal.addEventListener('abort', () => no(new Error('stopped'))) }) }, ...more,
  })
  open.push(b)
  return { b, put, learned, kept: () => kept, give, asked }
}
describe('one question to two models', () => {
  it('asks one after the other here, and keeps only what was taken', async () => {
    const x = make(); x.b.ask('s', 'Why?', [...two], 'You are.'); await soon(); expect(x.asked).toEqual(['a'])
    x.give['a']!(answer('Because.')); await soon(); expect(x.asked).toEqual(['a', 'b']); expect(() => x.b.take('s', 1)).toThrow('not finished'); expect(x.put).toEqual([])
    x.give['b']!(answer('So.')); await soon(); x.b.take('s', 1)
    expect(x.put.map((e) => e.type)).toEqual(['message.user', 'answer.started', 'answer.done']); expect(x.put[2]).toMatchObject({ text: 'So.' }); expect(x.learned).toEqual(['b', 'a']); expect(x.b.get('s')).toBeNull(); expect(x.kept()).toEqual([])
  })
  it('asks both at once when one is elsewhere, and a fault of one leaves the other', async () => {
    const x = make({ elsewhere: (id) => id === 'b' }); x.b.ask('s', 'Why?', [...two], ''); await soon(); expect(x.asked).toEqual(['a', 'b'])
    x.give['a']!(answer('')); x.give['b']!(answer('So.')); await soon(); expect(x.b.get('s')!.sides.map((s) => s.state)).toEqual(['failed', 'done']); x.b.take('s', 1); expect(x.learned).toEqual([])
  })
  it('knows after a restart what was not finished', async () => {
    const x = make(); x.b.ask('s', 'Why?', [...two], ''); await soon(); x.give['a']!(answer('Because.')); await soon(); const y = make({ read: x.kept }); expect(y.b.get('s')!.sides.map((s) => s.state)).toEqual(['done', 'stopped']); y.b.take('s', 0); expect(y.put).toHaveLength(3)
  })
  it('does not bring a question in twice when the app was closed right after the choice', async () => {
    const x = make(); x.b.ask('s', 'Why?', [...two], ''); await soon(); x.give['a']!(answer('Because.')); await soon(); x.give['b']!(answer('So.')); await soon(); const left = x.kept(); x.b.take('s', 0)
    const asked = x.put[0] as Extract<EventBody, { type: 'message.user' }>, y = make({ read: () => left, messages: () => [{ id: asked.messageId, role: 'user', text: 'Why?', thinking: '', state: 'done', at: '' }] }); expect(y.b.get('s')).toBeNull(); expect(y.kept()).toEqual([])
  })
  it('gives each model the newest of the chat, beginning with the user', () => {
    const m = (role: Message['role'], text: string): Message => ({ id: text.slice(0, 3), role, text, thinking: '', state: 'done', at: '' }), all = [m('user', 'x'.repeat(9_000)), m('assistant', 'one'), m('user', 'two'), m('assistant', 'three')]
    expect(turnsFor(all, 'four', 4_096, 'S').map((t) => t.content)).toEqual(['S', 'two', 'three', 'four'])
  })
})
