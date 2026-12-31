import { describe, expect, it } from 'vitest'
import { Floor, OUTSIDE } from '../../src/sessions/floor.ts'
import { LIGHT, world } from '../mix/helpers.ts'

const never = new AbortController().signal
/** Says in `got` who may begin, in this order. */
const ask = (f: Floor, got: string[], id: string, app = false, signal = never): Promise<void> => f.take(id, app, signal).then(() => { got.push(id) }, () => { got.push(`${id} stopped`) })
const soon = (): Promise<void> => new Promise((r) => { setTimeout(r, 0) })

describe('two chats at once', () => {
  it('the second one waits, and gets its turn when the first one fails or is stopped', async () => {
    const w = await world()
    try {
      const h = w.service.handlers, open = async () => { const s = await w.session('chat', null); return h['sessions.update']({ id: s.id, modelId: LIGHT }) }
      const fail = await open(), second = await open(), stopped = await open(), last = await open()
      let go!: () => void
      const held = new Promise<void>((ok) => { go = ok })
      w.light = async (x, signal) => {
        if (x.order.endsWith('first')) { await held; throw new Error('It broke.') }
        if (x.order.endsWith('hang')) await new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason as Error), { once: true }) })
        return `Answer to ${x.order.split('\n').at(-1)}`
      }
      await h['chat.send']({ sessionId: fail.id, text: 'first' })
      await w.until(() => w.lightSeen.some((x) => x.order.endsWith('first')))
      await h['chat.send']({ sessionId: second.id, text: 'second' })
      await w.until(() => !!w.service.sessions.get(second.id).waits)
      expect(w.lightSeen.some((x) => x.order.endsWith('second'))).toBe(false)
      go(); await w.idle(second.id)
      expect(w.last(second.id).text).toBe('Answer to second')
      await h['chat.send']({ sessionId: stopped.id, text: 'hang' })
      await w.until(() => w.lightSeen.some((x) => x.order.endsWith('hang')))
      await h['chat.send']({ sessionId: last.id, text: 'after' })
      await h['chat.stop']({ sessionId: stopped.id })
      await w.idle(last.id)
      expect(w.last(last.id).text).toBe('Answer to after')
      expect([w.service.chat.floor.now, w.service.chat.floor.line]).toEqual([null, []])
    } finally { await w.close() }
  }, 30_000)
})
describe('one prompt at a time', () => {
  it('keeps the floor from the first step to the last', async () => {
    const f = new Floor(), got: string[] = []
    void ask(f, got, 'a'); void ask(f, got, 'b'); await soon(); expect(got).toEqual(['a']); expect([f.now, f.line]).toEqual(['a', ['b']])
    f.leave('a', true); await soon(); expect(got).toEqual(['a'])
    void ask(f, got, 'a'); await soon(); f.leave('a', false); await soon(); expect(got).toEqual(['a', 'a', 'b']); expect([f.now, f.line]).toEqual(['b', []])
    f.leave('b', false); expect(f.now).toBeNull()
  })
  it('gives it up while the user is asked, and comes back after the one who had it meanwhile', async () => {
    const f = new Floor(), got: string[] = []
    void ask(f, got, 'a'); void ask(f, got, 'b'); await soon(); f.leave('a', true); f.rest('a'); await soon(); expect(f.now).toBe('b')
    void ask(f, got, 'a'); await soon(); expect(got).toEqual(['a', 'b']); f.leave('b', false); await soon(); expect(got).toEqual(['a', 'b', 'a'])
  })
  it('lets several steps of the same prompt run together, and only the last one ends it', async () => {
    const f = new Floor(), got: string[] = []
    void ask(f, got, 'x'); void ask(f, got, 'a'); void ask(f, got, 'a'); void ask(f, got, 'b'); await soon(); f.leave('x', false); await soon(); expect(got).toEqual(['x', 'a', 'a'])
    f.leave('a', false); await soon(); expect(f.now).toBe('a'); f.leave('a', false); await soon(); expect(f.now).toBe('b')
  })
  it('lets a person go before assistants, also between two steps of one', async () => {
    const f = new Floor(), got: string[] = []
    void ask(f, got, 'plan', true); void ask(f, got, 'other', true); void ask(f, got, 'me'); await soon(); expect(got).toEqual(['plan'])
    f.leave('plan', true); void ask(f, got, 'plan', true); await soon(); expect(got).toEqual(['plan', 'me'])
    f.leave('me', false); await soon(); expect(got).toEqual(['plan', 'me', 'other']); f.leave('other', false); await soon(); expect(got.at(-1)).toBe('plan')
  })
  it('forgets who stops while they wait', async () => {
    const f = new Floor(), got: string[] = [], stop = new AbortController(); let told = 0
    const g = new Floor(() => { told++ }); void ask(g, [], 'a'); expect(told).toBe(1)
    void ask(f, got, 'a'); void ask(f, got, 'b', false, stop.signal); void ask(f, got, 'c'); stop.abort(new Error('stop')); await soon(); expect(got).toEqual(['a', 'b stopped']); expect(f.line).toEqual(['c'])
    f.leave('a', false); await soon(); expect(f.now).toBe('c'); void ask(f, got, 'd', false, stop.signal); await soon(); expect(got.at(-1)).toBe('d stopped')
  })
  it('passes the turn on when the one that has it fails or is stopped', async () => {
    const f = new Floor(), got: string[] = []
    void ask(f, got, 'a'); void ask(f, got, 'b'); void ask(f, got, 'c'); await soon()
    // However a step ends, it leaves. The next one begins at once.
    f.leave('a', false); await soon(); expect(got).toEqual(['a', 'b'])
    f.leave('b', true); f.rest('b'); await soon(); expect(got).toEqual(['a', 'b', 'c']); expect(f.line).toEqual([])
    f.leave('c', false); expect(f.now).toBeNull()
  })
  it('is not moved by one that leaves without having the floor', async () => {
    const f = new Floor(), got: string[] = []
    void ask(f, got, 'a'); void ask(f, got, 'b'); await soon(); f.leave('b', false); f.rest('b'); await soon(); expect([f.now, got]).toEqual(['a', ['a']])
  })
  it('lets another program in between two steps, since a command of the agent may wait for it', async () => {
    const f = new Floor(), got: string[] = []
    void ask(f, got, 'a'); await soon(); f.leave('a', true); void ask(f, got, OUTSIDE); await soon(); expect(got).toEqual(['a', OUTSIDE]); f.leave(OUTSIDE, false); expect(f.now).toBe('a')
  })
})
