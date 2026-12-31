import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppEvent, MoreWords } from '@app/shared'
import { More, type KeptMore } from '../../src/sessions/more.ts'
import { saidIn } from '../../src/sessions/bring.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

describe('words while the AI works', () => {
  let w: World
  beforeEach(async () => { w = await world() })
  afterEach(async () => { await w.close() })
  const more = (id: string, text: string): Promise<MoreWords[]> => Promise.resolve(w.service.handlers['more.add']({ sessionId: id, text })) as Promise<MoreWords[]>

  it('reach it with its next step, and stay in the chat', async () => {
    const s = await w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT }); let n = 0
    w.light = async () => { if (n++) return 'Two lines, as you wish.'; expect(await more(s.id, 'Only two lines please')).toHaveLength(1); return [['about_this_app', { part: 'computer' }]] }
    const m = await w.say(s.id, 'Tell me about my computer'); expect(m.text).toBe('Two lines, as you wish.'); expect(m.added).toMatchObject([{ step: 1, text: 'Only two lines please' }])
    const turns = w.lightSeen[1]!.turns; expect(turns.at(-1)).toMatchObject({ role: 'user' }); expect(turns.at(-1)!.content).toContain('Only two lines please'); expect(turns.at(-2)!.role).toBe('tool')
    expect(await w.service.handlers['more.get']({ sessionId: s.id })).toEqual([]); expect(saidIn(w.service.sessions.messages(s.id)).map((x) => x.role)).toEqual(['user', 'user', 'assistant'])
  })
  it('become the next message when the answer ends first', async () => {
    const s = await w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT }); let n = 0
    w.light = async () => { if (n++) return 'Second.'; await more(s.id, 'And then?'); return 'First.' }
    await w.say(s.id, 'Go'); await w.until(() => w.service.sessions.messages(s.id).length === 4); await w.idle(s.id); expect(w.service.sessions.messages(s.id).map((m) => m.text)).toEqual(['Go', 'First.', 'And then?', 'Second.'])
  })
})
describe('the list of them', () => {
  const make = (kept: KeptMore = {}, events: AppEvent[] = []): { m: More; sent: string[]; is: { working: boolean } } => { const sent: string[] = [], is = { working: true }; return { sent, is, m: new More({ read: () => kept, write: () => {}, onChange: () => {}, working: () => is.working, send: async (_, t) => { sent.push(t) }, events: () => events, every: 1 }) } }
  const e = (type: string, more: object = {}): AppEvent => ({ type, sessionId: 's', ...more }) as unknown as AppEvent, soon = (): Promise<void> => new Promise((r) => setTimeout(r, 30))
  it('waits for the user after a stop', async () => {
    const x = make(); await x.m.add('s', 'one'); await x.m.add('s', 'two'); x.m.onEvent(e('answer.stopped')); x.is.working = false; await soon(); expect(x.sent).toEqual([]); expect(x.m.next('s')).toEqual([]); expect(x.m.get('s').every((w) => w.held)).toBe(true)
    await x.m.send('s'); expect(x.sent).toEqual(['one\n\ntwo']); expect(x.m.get('s')).toEqual([])
  })
  it('sends nothing by itself after a restart, and nothing twice', () => { const x = make({ s: [{ id: 'a', text: 'one', at: '' }, { id: 'b', text: 'two', at: '' }] }, [e('message.added', { id: 'a' })]); expect(x.m.get('s')).toEqual([{ id: 'b', text: 'two', at: '', held: true }]) })
  it('gives one back for the field', async () => { const x = make(), [one] = await x.m.add('s', 'one'); expect(x.m.take('s', one!.id)).toEqual({ text: 'one' }); expect(() => x.m.take('s', one!.id)).toThrow('already') })
  it('waits as long as the chat is not free', async () => {
    const x = make(); await x.m.add('s', 'one'); x.m.onEvent(e('answer.done')); await soon(); await soon(); expect(x.sent).toEqual([]); x.is.working = false; for (let i = 0; i < 20 && !x.sent.length; i++) await soon(); expect(x.sent).toEqual(['one'])
  })
})
