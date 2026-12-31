import { afterEach, describe, expect, it } from 'vitest'
import type { AppEvent } from '@app/shared'
import { NightWork, type KeptNight, type NightOptions } from '../../src/work/night.ts'

const soon = async (): Promise<void> => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)) }
const open: NightWork[] = []
afterEach(() => { for (const n of open.splice(0)) n.close() })
type State = 'running' | 'needs-you' | 'done' | 'failed'
const night = (more: Partial<NightOptions> = {}): { n: NightWork; states: Record<string, State>; began: string[]; is: (id: string, s: State) => Promise<void>; kept: () => KeptNight | null } => {
  const states: Record<string, State> = {}, began: string[] = []
  let kept: KeptNight | null = null
  const n = new NightWork({
    read: () => kept, write: (x) => { kept = structuredClone(x) }, onChange: () => {}, begin: async (j) => { began.push(j.text); states[j.text] = 'running'; return { sessionId: j.text, messageId: 'm' } },
    look: (id) => (states[id] ? { state: states[id], says: 'Here it is.' } : null), busyIn: (f) => began.some((t) => t.startsWith(f) && (states[t] === 'running' || states[t] === 'needs-you')), stop: () => {}, breathe: async () => {}, every: 1e6, ...more,
  })
  open.push(n)
  return { n, states, began, kept: () => kept, is: async (id, s) => { states[id] = s; n.onEvent({ type: 'answer.done', sessionId: id } as AppEvent); await soon() } }
}
const states = (n: NightWork): string[] => n.get().jobs.map((j) => j.state)

describe('the jobs for the night', () => {
  it('does one after the other and ends', async () => {
    const x = night(); for (const t of ['one', 'two']) x.n.add({ text: t, kind: 'chat', folder: null })
    await soon(); expect(x.began).toEqual([])
    x.n.start(false); await soon(); expect(x.began).toEqual(['one'])
    await x.is('one', 'done'); expect(x.began).toEqual(['one', 'two']); expect(x.n.get().jobs[0]!.says).toBe('Here it is.')
    await x.is('two', 'failed'); expect(states(x.n)).toEqual(['done', 'failed']); expect(x.n.get().on).toBe(false)
  })
  it('goes on with another folder when one needs a yes', async () => {
    const x = night(); x.n.add({ text: 'a1', kind: 'work', folder: 'a' }); x.n.add({ text: 'a2', kind: 'work', folder: 'a' }); x.n.add({ text: 'b1', kind: 'work', folder: 'b' })
    x.n.start(false); await soon(); await x.is('a1', 'needs-you'); expect(x.began).toEqual(['a1', 'b1'])
    await x.is('b1', 'done'); expect(states(x.n)).toEqual(['needs-you', 'waits', 'done']); expect(x.n.get()).toMatchObject({ on: true }); expect(x.n.get().jobs[1]!.why).toContain('your yes')
    await x.is('a1', 'done'); expect(x.began).toEqual(['a1', 'b1', 'a2'])
  })
  it('begins nothing after the time, after a stop, or by itself after a restart', async () => {
    let now = 1e12
    const x = night({ now: () => new Date(now) }); x.n.add({ text: 'one', kind: 'chat', folder: null }); x.n.add({ text: 'two', kind: 'chat', folder: null })
    x.n.start(false, new Date(now + 1_000).toISOString()); await soon(); now += 2_000; await x.is('one', 'done'); expect(x.began).toEqual(['one']); expect(x.n.get().on).toBe(false)
    const y = night({ read: () => ({ on: true, quiet: true, jobs: [{ id: '1', text: 'one', kind: 'chat', folder: null, state: 'waits' }] }) }); y.n.begin(); await soon(); expect(y.began).toEqual([]); expect(y.n.get().on).toBe(false)
  })
  it('says after a restart that the app was closed, and not that somebody stopped it', () => {
    const jobs = [{ id: '1', text: 'one', kind: 'chat' as const, folder: null, state: 'works' as const, sessionId: 'one', messageId: 'm' }, { id: '2', text: 'two', kind: 'chat' as const, folder: null, state: 'works' as const }]
    const x = night({ read: () => ({ on: true, quiet: true, jobs }), look: () => ({ state: 'stopped', says: '' }) }); x.n.begin(); expect(states(x.n)).toEqual(['stopped', 'stopped']); expect(x.n.get().jobs.map((j) => j.why)).toEqual(['The app was closed while it worked.', 'The app was closed while it began.'])
  })
  it('stops a job that was just being begun', async () => {
    const stopped: string[] = []; let go = (): void => {}
    const x = night({ stop: (id) => { stopped.push(id) }, begin: (j) => new Promise((ok) => { go = () => ok({ sessionId: j.text, messageId: 'm' }) }) }); x.n.add({ text: 'one', kind: 'chat', folder: null })
    x.n.start(false); await soon(); x.n.stop(true); expect(stopped).toEqual([]); go(); await soon(); expect(stopped).toEqual(['one'])
  })
  it('changes only what has not begun', async () => {
    const x = night(); x.n.add({ text: 'one', kind: 'chat', folder: null }); x.n.add({ text: 'two', kind: 'chat', folder: null })
    const [one, two] = x.n.get().jobs; x.n.change(two!.id, { to: 0 }); expect(x.n.get().jobs.map((j) => j.text)).toEqual(['two', 'one'])
    x.n.start(false); await soon(); expect(() => x.n.change(two!.id, { text: 'x' })).toThrow('begun'); expect(() => x.n.remove(two!.id)).toThrow('begun'); x.n.remove(one!.id); expect(x.n.get().jobs).toHaveLength(1)
  })
})
