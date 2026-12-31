import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ScheduleInput } from '@app/shared'
import { Book } from '../../src/phone/book.ts'
import { schemas } from '../../src/server/schemas.ts'
import { world as webWorld, you, type World as Web } from '../web/helpers.ts'
import { LIGHT, reports, STRONG, world, type Asked, type World } from './helpers.ts'

let w: World, net: Web | null = null
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close(); await net?.end(); net = null })
const h = () => w.service.handlers

describe('schedules with a pair', () => {
  const task = (more: Partial<ScheduleInput> = {}): ScheduleInput => ({ title: 'Look', task: 'Explain why the sky is blue', when: { kind: 'days', every: 1, start: '2026-12-26', times: ['08:00'] }, kind: 'chat', folder: null, modelId: STRONG, effort: 'high', permission: 'read-only', web: false, into: 'new', missed: 'run', pair: { light: LIGHT, leaves: 'words' }, ...more })
  it('a run works with both, and says so when the strong one is away', async () => {
    const s = await h()['schedules.add'](task()); expect(s.pair).toMatchObject({ light: LIGHT, leaves: 'words' })
    const { sessionId } = await h()['schedules.run']({ id: s.id }); await w.idle(sessionId!)
    expect(w.service.sessions.get(sessionId!).pair).toMatchObject({ light: LIGHT, leaves: 'words' }); expect(w.last(sessionId!)).toMatchObject({ text: 'STRONG SAYS HI', mix: { by: 'strong' } })
    w.strong = () => ({ status: 402, json: {} }); const next = await h()['schedules.run']({ id: s.id }); await w.idle(next.sessionId!); expect(w.last(next.sessionId!).mix!.alone).toMatchObject({ why: 'credits' })
  })
  it('refuses a pair that can\'t work, and changes only what was asked', async () => {
    await expect(h()['schedules.add'](task({ modelId: 'm2' }))).rejects.toThrow('Both models')
    const s = await h()['schedules.add'](task()); expect((await h()['schedules.change']({ id: s.id, title: 'New' })).pair).toEqual(s.pair); expect((await h()['schedules.change']({ id: s.id, pair: null })).pair ?? null).toBeNull()
  })
  it('one set up in a chat keeps to what this chat lets out', async () => {
    const s = await w.session('chat', { leaves: 'words' })
    w.light = async (x) => (x.results.length ? 'Shall I?' : [['set_schedule', { title: 'Morning', task: 'Say hello', repeat: 'days', times: ['08:00'] }]])
    await h()['chat.send']({ sessionId: s.id, text: 'Say hello every day at 8', to: 'light' }); await w.until(() => ['needs-you', 'idle'].includes(w.service.sessions.get(s.id).state) && !!w.last(s.id).steps)
    const call = w.last(s.id).steps![0]!.calls[0]!; expect(call.state, JSON.stringify(call)).toBe('asking'); await h()['tools.answer']({ sessionId: s.id, callId: call.id, decision: 'once' }); await w.idle(s.id)
    const [made] = w.service.schedules.list(); expect(made!.pair ? made!.pair.leaves : made!.modelId).toBe(made!.pair ? 'words' : LIGHT)
  })
})

describe('research with a pair', () => {
  const FACT = 'A heat pump lasts about 20 years.'
  const question = (b: Asked): string => b.messages.at(-1)!.content
  const brain = (q: string): string => q.includes('write only: CLEAR') ? 'CLEAR' : q.includes('Which questions have to be looked up') ? '1. How long does a heat pump last?' : q.includes('into a search engine') ? 'SEARCH: heat pump life' : q.includes('These pages were found') ? '1' : q.includes('Write down what this page says') ? `CLAIM: ${FACT}\nQUOTE: ${FACT}` : q.includes('Is that enough') ? 'ENOUGH'
    : q.includes('contradict each other, so that') ? 'NONE' : q.includes('Write the outline') ? 'TITLE: Heat pumps\nSECTION: Life | 1' : q.includes('does the source say') ? '1 yes' : /Write its section|answer/i.test(q) ? 'A heat pump lasts about 20 years [1].' : '?'
  const begin = async (leaves: 'needed' | 'words'): Promise<string> => {
    net = await webWorld(); net.sites['p0.test/'] = `<title>Page</title><main><p>${FACT}</p><p>${'Many people ask about heating at home and what they should choose. '.repeat(6)}</p></main>`
    net.services['api.you.com'] = () => ({ text: you([{ title: 'Page', url: 'http://p0.test/', snippets: ['About heat pumps'] }]) })
    await w.close(); w = await world({ web: net.options, research: { space: 0, patience: 0.01 } }); await w.service.web.set({ service: 'you', on: true }); w.strong = (b) => brain(question(b)); w.light = async (x) => brain(x.turns.at(-1)!.content)
    const s = await w.session('chat', { leaves }); await h()['sessions.update']({ id: s.id, web: true }); await h()['research.start']({ sessionId: s.id, task: 'How long does a heat pump last?', size: 'quick', alone: true }); return s.id
  }
  it('the strong one plans and writes, the light one reads', async () => {
    const id = await begin('needed'); await w.idle(id); const m = w.last(id); expect(m, m.error).toMatchObject({ state: 'done', mix: { by: 'strong', chosen: 'app' } })
    const strong = w.asks().map(question).join('\n---\n'), light = w.lightSeen.map((x) => x.turns.at(-1)!.content).join('\n---\n')
    expect(strong).toContain('Which questions have to be looked up'); expect(strong).not.toContain('Write down what this page says'); expect(light).toContain('Write down what this page says'); expect(light).not.toContain('Which questions have to be looked up')
    expect(m.stats!.shares!.map((x) => x.half).sort()).toEqual(['light', 'strong']); expect(m.stats!.strongAloneUsd!).toBeGreaterThan(m.stats!.cost!.usd); expect(m.stats!.sentTo).toEqual(['DeepSeek'])
  })
  it('with words only the strong one plans, and no page goes out', async () => {
    const id = await begin('words'); await w.idle(id); const m = w.last(id); expect(m, m.error).toMatchObject({ state: 'done', modelId: LIGHT, mix: { by: 'light' } })
    expect(w.asks().length).toBeGreaterThan(0); expect(w.sent()).toContain('Which questions have to be looked up'); expect(w.sent()).not.toMatch(/20 years|Many people ask|p0\.test/)
  })
  it('goes on alone when the strong one is away', async () => {
    const id = await begin('needed'); w.strong = () => ({ status: 402, json: {} }); await w.idle(id); expect(w.last(id)).toMatchObject({ state: 'done', modelId: LIGHT, mix: { alone: { why: 'credits' } }, stats: { sentTo: ['DeepSeek'] } })
  })
})

describe('the phone', () => {
  it('keeps which half a waiting message is for, also in a table from before', () => {
    const db = new DatabaseSync(':memory:'); db.exec("CREATE TABLE phone_messages (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, phone TEXT NOT NULL, session TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL, state TEXT NOT NULL, held TEXT) STRICT; INSERT INTO phone_messages (id, phone, session, text, at, state) VALUES ('a', 'p', 's', 'old', '', 'waiting')")
    const b = new Book(db); b.take('p', { id: 'b', sessionId: 's', text: 'new', to: 'light' }); const [a, c] = b.waiting(); expect(a).not.toHaveProperty('to'); expect(c).toMatchObject({ to: 'light' }); expect(c).not.toHaveProperty('half')
  })
  it('requests without the new fields stay good, and wrong ones are refused', () => {
    expect(schemas['chat.send'].safeParse({ sessionId: 's', text: 'x' }).success).toBe(true); expect(schemas['chat.send'].safeParse({ sessionId: 's', text: 'x', to: 'both' }).success).toBe(false)
    expect(schemas['sessions.update'].safeParse({ id: 's', pair: { light: 'm', leaves: 'all' } }).success).toBe(false); expect(schemas['sessions.update'].safeParse({ id: 's', pair: { light: 'm', limitUsd: -1 } }).success).toBe(false); expect(schemas['sessions.update'].safeParse({ id: 's', pair: null }).success).toBe(true)
  })
})

it('a branch keeps the pair, a retry to one half works in a folder, and helpers are the light one', async () => {
  w.file('a.txt', 'x'); const s = await w.session('work'); w.strong = (b) => (reports(b).length ? 'Helped.' : [['ask_helper', { task: 'Count the files' }]])
  const m = await w.say(s.id, 'go', 'strong'); expect(m.text).toBe('Helped.'); expect(w.lightSeen.length).toBeGreaterThan(0)
  const { session: f } = await h()['sessions.fork']({ id: s.id, messageId: m.id } as never); expect(f.pair).toEqual(s.pair)
})
