import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Session } from '@app/shared'
import type { Case } from '../../src/auto/learn.ts'
import { ALONE_MS, type Quick } from '../../src/auto/tries.ts'
import { LIGHT, STRONG, world, type Do, type World } from '../mix/helpers.ts'

let w: World, quick: Quick
beforeEach(async () => {
  quick = { on: true, model: LIGHT, plugged: true, idleMs: ALONE_MS, full: false, busy: false, unloadMs: 1_000, heat: 40 }
  w = await world({ trySenses: { quick: () => quick, dark: async () => false, card: async () => 0, faults: async () => ({ known: true, at: null }) }, tries: { every: 0, look: 10, settle: 5 } }, { name: 'Big', specId: 'moe-35b', bytes: 20e9 })
})
afterEach(async () => { await w.close() })
const h = () => w.service.handlers, cases = (): Case[] => w.service.preferences.keep<{ cases: Case[] }>('lessons')?.cases ?? []
const make = async (kind: 'chat' | 'work' = 'chat'): Promise<Session> => { const s = await h()['sessions.create']({ kind, ...(kind === 'work' ? { folder: w.project } : {}) }); return h()['sessions.update']({ id: s.id, web: false, ...(kind === 'work' ? { permission: 'free-in-folder' as const } : {}) }) }

describe('what is kept of an answer', () => {
  it('numbers and a kind, never words, names or which chat it was', async () => {
    const s = await make('work'); w.light = async () => 'The password of Mrs Eskeldorp is in secrets.txt.'
    await w.say(s.id, 'Look for Eskeldorp in C:/private/diary.txt')
    expect(cases()).toHaveLength(1); expect(Object.keys(cases()[0]!).sort()).toEqual(['at', 'effort', 'kind', 'model', 'seconds', 'tokens', 'weight'])
    const kept = JSON.stringify(w.service.preferences.keep('lessons')); for (const secret of ['Eskeldorp', 'diary', 'password', s.id]) expect(kept).not.toContain(secret)
  })
  it('it isn\'t part of a profile that is given away', async () => { const s = await make(); await w.say(s.id, 'hello'); expect(JSON.stringify(w.service.profiles.values())).not.toMatch(/lessons|cases|tries/) })
  it('a hand-over is kept as such, one step heavier', async () => {
    const s = await make('work'); let n = 0; w.light = async () => (++n <= 9 ? [['run_command', { command: 'node -e "process.exit(3)"' }]] as Do : 'It works now.')
    await w.say(s.id, 'hello'); expect(cases().map((c) => c.sign)).toEqual(expect.arrayContaining(['more', 'handed']))
  })
  it('"that is wrong", "again" and going back are put on the answer before', async () => {
    const s = await make(); await w.say(s.id, 'What is the capital of Peru?'); await w.say(s.id, 'that is wrong'); expect(cases()[0]!.sign).toBe('wrong')
    await h()['chat.again']({ sessionId: s.id }); await w.idle(s.id); expect(cases()[1]!.sign).toBe('again')
    const last = w.service.sessions.messages(s.id).findLast((m) => m.role === 'user')!; await h()['sessions.rewind']({ id: s.id, messageId: last.id }); expect(cases()[2]!.sign).toBe('back')
  })
  it('nothing where the user picked the thinking, where it is turned off, or while the screen was off', async () => {
    const s = await make(); await h()['sessions.update']({ id: s.id, effort: 'high' }); await w.say(s.id, 'hello'); expect(cases()).toEqual([])
    const t = await make(); await h()['settings.set']({ learns: false }); await w.say(t.id, 'hello'); expect(cases()).toEqual([])
    await h()['settings.set']({ learns: true }); const { chat } = w.service.engine as any; (w.service.engine as any).chat = async (...a: unknown[]) => { const r = await chat(...a); return { ...r, stats: { ...r.stats, dark: true } } }
    await w.say(t.id, 'hello'); expect(cases()).toEqual([]); (w.service.engine as any).chat = chat
  })
  it('what was learned is used where Auto picks the thinking, and nowhere else', async () => {
    const s = await make(); w.light = async () => 'Fine.'
    await w.say(s.id, 'hello'); const c = cases()[0]!; expect(c.effort).toBe('off')
    for (let i = 0; i < 8; i++) w.service.learner.add({ ...c, sign: 'wrong' }, ['off', 'low', 'high'])
    await w.say(s.id, 'hello'); expect(w.lightSeen.at(-1)!.effort).toBe('low')
    await h()['sessions.update']({ id: s.id, effort: 'off' }); await w.say(s.id, 'hello'); expect(w.lightSeen.at(-1)!.effort).toBe('off')
  })
  it('a model elsewhere is not asked for small tasks', () => { expect(w.service.learner.open(STRONG, ['off', 'short'], () => true)).toEqual([]) })
})

describe('the small tasks in the app', () => {
  const ready = (): void => { for (let i = 0; i < 3; i++) w.service.learner.add({ at: Date.now(), kind: 'sums', weight: 0, model: LIGHT, effort: 'low', tokens: 5, seconds: 1 }, ['off', 'low', 'high']) }
  it('the test for accounts comes first, touches no chat, and a case that is broken off does not count', async () => {
    const s = await make(); await w.say(s.id, 'hello'); const before = JSON.stringify(w.service.sessions.messages(s.id)), n = w.lightSeen.length
    // Three cases are answered. In the fourth somebody comes back, and it only ends because it is broken off.
    let left = 4; w.light = (_, signal) => { if (--left) return Promise.resolve('What do you mean?'); quick = { ...quick, idleMs: 3 }; return new Promise((_ok, no) => { signal.addEventListener('abort', () => no(signal.reason), { once: true }) }) }
    await w.service.tries.tick()
    const part = (await h()['accounts.get']()).models.find((m) => m.modelId === LIGHT)!
    expect(w.lightSeen.length).toBeGreaterThan(n); expect(part.class).toBe('new'); expect(part.part!.done).toBe(3); expect(left).toBe(0)
    expect(JSON.stringify(w.lightSeen.slice(n).map((x) => x.turns))).not.toContain('hello'); expect(JSON.stringify(w.service.sessions.messages(s.id))).toBe(before)
  })
  it('go to the model that is loaded, and never touch a chat', async () => {
    const s = await make(); await w.say(s.id, 'hello'); ready(); const before = JSON.stringify(w.service.sessions.messages(s.id)), n = w.lightSeen.length
    // The test for accounts comes first, and here it is done.
    w.service.trust.done = () => true
    // The sections of the model's card come before them.
    let left = 80; w.light = async () => { if (!--left) quick = { ...quick, idleMs: 3 }; return '12' }
    await w.service.tries.tick(); expect(w.lightSeen.length).toBeGreaterThan(n)
    for (const x of w.lightSeen.slice(n)) { expect(x.turns).toHaveLength(1); expect(x.turns[0]!.content).not.toContain('hello') }
    expect(JSON.stringify(w.service.sessions.messages(s.id))).toBe(before); expect(w.sent()).not.toContain('Answer with the number only'); expect((await h()['learned.get']()).tries).toBeGreaterThan(0)
  })
  it('a message ends them at once, and is answered', async () => {
    const s = await make(); ready(); w.light = (_, signal) => new Promise((ok, no) => { if (!w.service.tries.running) return ok('Hello.'); signal.addEventListener('abort', () => no(signal.reason), { once: true }) })
    const go = w.service.tries.tick(); await new Promise((r) => setTimeout(r, 40)); expect(w.service.tries.running).toBe(true); expect(w.service.worksHere()).toBe(false)
    const from = performance.now(), m = await w.say(s.id, 'hello'); expect(m.text).toBe('Hello.'); expect(performance.now() - from).toBeLessThan(1_000); await go; expect(w.service.tries.running).toBe(false)
  })
  it('"forget" leaves nothing of them', async () => { ready(); await w.service.tries.tick(); expect((await h()['learned.forget']())).toMatchObject({ answers: 0, tries: 0, steps: [], lastTry: null }); expect(cases()).toEqual([]) })
})
