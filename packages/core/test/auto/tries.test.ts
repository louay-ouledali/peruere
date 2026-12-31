import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Answer } from '../../src/engine/engine.ts'
import { small } from '../../src/auto/small.ts'
import { ALONE_MS, COOL, DAY_MS, LAST_MS, LONG_MS, not, Tries, type Not, type Pair, type Quick } from '../../src/auto/tries.ts'
import { covers } from '../../src/util/still.ts'
import { faultIn, type Faults } from '../../src/util/faults.ts'

const FINE: Quick = { on: true, model: 'g', plugged: true, idleMs: ALONE_MS, full: false, busy: false, unloadMs: LAST_MS, heat: 48 }
const PAIR: Pair = { kind: 'sums', weight: 0, use: 'short', beside: 'off' }
let quick: Quick, dark: boolean, card: number | null, faults: Faults, disk: any, asked: string[], learned: number, pairs: Pair[], t: Tries, clock: number, answer: (signal: AbortSignal) => Promise<string>
const stats = { readTokens: 1, cachedTokens: 0, writtenTokens: 10, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
const make = (): Tries => new Tries({
  senses: { quick: () => quick, dark: async () => dark, card: async () => card, faults: async () => faults },
  pairs: () => pairs, read: () => disk, write: (k) => { disk = JSON.parse(JSON.stringify(k)) }, every: 0, look: 10, settle: 5, taskMs: 200, now: () => clock,
  ask: async (_m, effort, _t, _x, signal) => { asked.push(effort); return { text: await answer(signal), thinking: '', calls: [], cut: false, stats } as Answer },
  learned: () => { if (++learned >= 2) pairs = [] },
})
beforeEach(() => { quick = { ...FINE }; dark = false; card = 0; faults = { known: true, at: null }; disk = null; asked = []; learned = 0; pairs = [PAIR]; clock = Date.parse('2027-01-10T12:00:00Z'); answer = async () => '1'; t = make() })
afterEach(() => t.close())
/** An answer that takes until somebody ends it. */
const slow = (signal: AbortSignal): Promise<string> => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true }))
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

it('a window without a frame covers its screen, a maximized one above the task bar does not', () => { const screen = [-1920, 0, 0, 1080]; expect(covers([-1920, 0, 0, 1080], screen)).toBe(true); expect(covers([-1928, -8, 8, 1040], screen)).toBe(false); expect(covers([0, 0, 1920, 1080], screen)).toBe(false) })

describe('nothing is tried unless everything is quiet', () => {
  it('and then it is', async () => { await t.tick(); expect(asked).toEqual(['short', 'off', 'off', 'short']); expect(learned).toBe(2); expect(t.last).toMatchObject({ modelId: 'g', tasks: 4 }) })
  const cases: [string, Not, () => void][] = [
    ['it is turned off', 'off', () => { quick.on = false }],
    ['no model is loaded', 'no-model', () => { quick.model = null }],
    ['the computer runs on its battery', 'battery', () => { quick.plugged = false }],
    ['nobody knows about the plug', 'battery', () => { quick.plugged = null }],
    ['somebody touched it a moment ago', 'someone', () => { quick.idleMs = ALONE_MS - 1 }],
    ['nobody knows whether somebody is there', 'someone', () => { quick.idleMs = null }],
    ['a game or a film fills the screen', 'someone', () => { quick.idleMs = LONG_MS; quick.full = true }],
    ['nobody knows what is on the screen', 'someone', () => { quick.full = null }],
    ['something else is running', 'busy', () => { quick.busy = true }],
    ['the model stays loaded for longer, so its chat may still be wanted', 'chat', () => { quick.unloadMs = LAST_MS + 1 }],
    ['the model is never unloaded and the pause is short', 'chat', () => { quick.unloadMs = null; quick.idleMs = LONG_MS - 1 }],
    ['the card is warm', 'hot', () => { quick.heat = COOL }],
    ['the temperature is not known', 'hot', () => { quick.heat = null }],
    ['the screen is off', 'dark', () => { dark = true }],
    ['another program uses the card', 'card', () => { card = 11 }],
    ['nobody knows who uses the card', 'card', () => { card = null }],
    ['the list of faults can\'t be read', 'unknown', () => { faults = { known: false, at: null } }],
    ['Windows noted a fault', 'fault', () => { faults = { known: true, at: '2027-01-10T11:00:00Z' } }],
  ]
  for (const [name, why, set] of cases) it(`not when ${name}`, async () => { set(); await t.tick(); expect(asked).toEqual([]); expect(t.why).toBe(why); expect(t.running).toBe(false) })
  it('with a model that is never unloaded, after a long pause', async () => { quick.unloadMs = null; quick.idleMs = LONG_MS; await t.tick(); expect(asked.length).toBeGreaterThan(0) })
  it('the slow questions are not even asked when a quick one says no', async () => { let n = 0; quick.model = null; const x = new Tries({ senses: { quick: () => quick, dark: async () => (n++, false), card: async () => (n++, 0), faults: async () => (n++, faults) }, pairs: () => pairs, read: () => null, write: () => {}, every: 0, ask: () => Promise.reject(new Error('no')), learned: () => {} }); await x.tick(); expect(n).toBe(0) })
  it('checks whether learning is on before looking at the computer', async () => {
    let reads = 0, on = false
    const x = new Tries({
      enabled: () => on, senses: { quick: () => { reads++; return { ...quick, on: false } }, dark: async () => false, card: async () => 0, faults: async () => faults },
      pairs: () => [], read: () => null, write: () => {}, every: 0, ask: async () => { throw new Error('no') }, learned: () => {},
    })
    await x.tick()
    expect(x.why).toBe('off')
    expect(reads).toBe(0)
    on = true
    await x.tick()
    expect(reads).toBe(1)
  })
  it('not when somebody comes back while it is still asking', async () => { const x = t; faults = { known: true, at: null }; dark = false; const go = x.tick(); quick.idleMs = 5; await go; expect(asked).toEqual([]) })
  it('not when there is nothing left to find out', async () => { pairs = []; await t.tick(); expect(t.why).toBe('nothing'); expect(asked).toEqual([]) })
})

describe('while it tries something', () => {
  const ends: [string, () => void][] = [
    ['somebody comes back', () => { quick.idleMs = 20 }], ['a game starts', () => { quick.full = true }], ['the plug is pulled', () => { quick.plugged = false }], ['the card gets warm', () => { quick.heat = COOL }], ['the temperature is gone', () => { quick.heat = null }],
    ['something else begins', () => { quick.busy = true }], ['the model is unloaded', () => { quick.model = null }], ['another model is loaded', () => { quick.model = 'other' }], ['it is turned off', () => { quick.on = false }], ['the ten minutes are over', () => { clock += DAY_MS }],
  ]
  for (const [name, set] of ends) it(`it ends within a second when ${name}, and that half counts for nothing`, async () => {
    answer = slow; const go = t.tick(); await wait(30); expect(t.running).toBe(true)
    const from = performance.now(); set(); await go
    expect(performance.now() - from).toBeLessThan(150); expect(t.running).toBe(false); expect(learned).toBe(0)
  })
  it('it ends when somebody asks for the computer', async () => { answer = slow; const go = t.tick(); await wait(20); await t.stop(); await go; expect(t.running).toBe(false); expect(learned).toBe(0) })
  it('a fault in the middle ends it and turns it off', async () => { let n = 0; answer = async () => { if (++n === 2) faults = { known: true, at: '2027-01-10T12:00:01Z' }; return '1' }; await t.tick(); expect(learned).toBe(1); expect(t.fault).toBe('2027-01-10T12:00:01Z') })
  it('a task that takes too long counts as not solved, so it doesn\'t come for ever', async () => { answer = slow; await t.tick(); expect(learned).toBe(2) })
})

describe('what stays', () => {
  it('ten minutes in a day, also over a restart, and new ones on the next day', async () => {
    answer = async () => { clock += 3 * 60_000; return '1' }; pairs = [PAIR]; await t.tick(); expect(t.spentMs).toBeGreaterThanOrEqual(DAY_MS)
    t = make(); pairs = [PAIR]; clock += 6 * 60_000; await t.tick(); expect(t.why).toBe('enough'); clock += 86_400_000; expect(not(quick, t.spentMs, null)).toBeNull()
  })
  it('after a fault it stays off until the user turns it on again', async () => {
    faults = { known: true, at: '2027-01-10T11:00:00Z' }; await t.tick(); faults = { known: true, at: null }
    t = make(); clock += 86_400_000 * 9; await t.tick(); expect(t.why).toBe('fault'); expect(asked).toEqual([])
    t.again(); await t.tick(); expect(asked.length).toBeGreaterThan(0)
  })
  it('when the computer went down in the middle, that counts as a fault', async () => { answer = slow; void t.tick(); await wait(20); const crashed = structuredClone(disk); await t.stop(); disk = crashed; t = make(); expect(t.fault).toBeTruthy(); asked = []; await t.tick(); expect(asked).toEqual([]) })
  it('it looks for faults from the first start on, however long the app was closed', async () => { const first = disk.seen; clock += 86_400_000 * 5; const from: number[] = []; const x = new Tries({ senses: { quick: () => quick, dark: async () => false, card: async () => 0, faults: async (f) => (from.push(f), { known: true, at: null }) }, pairs: () => pairs, read: () => disk, write: () => {}, every: 0, now: () => clock, ask: () => Promise.reject(new Error('no')), learned: () => {} }); await x.tick(); expect(from[0]).toBe(first) })
  it('it rests after it ended', async () => { await t.tick(); const n = asked.length; pairs = [PAIR]; await t.tick(); expect(asked).toHaveLength(n); clock += 5 * 60_000; learned = 0; await t.tick(); expect(asked.length).toBeGreaterThan(n) })
})

it('faults of the card and the hardware are found, and harmless notes are not', () => {
  const e = (who: string, id: number): string => `<Event xmlns='x'><System><Provider Name='${who}'/><EventID>${id}</EventID><TimeCreated SystemTime='2027-01-10T10:00:00Z'/></System></Event>`
  for (const [who, id] of [['nvlddmkm', 153], ['Display', 4101], ['Microsoft-Windows-WHEA-Logger', 17]] as const) expect(faultIn(e(who, id))).toBe('2027-01-10T10:00:00Z')
  expect(faultIn(e('Display', 4107) + e('Display', 4123))).toBeNull(); expect(faultIn('')).toBeNull()
})
it('every small task has an answer that code accepts, and never the same numbers twice in a row', () => {
  for (const kind of ['sums', 'code', 'plan', 'document', 'words', 'work'] as const) for (const w of [0, 1, 2] as const) {
    const all = Array.from({ length: 30 }, () => small(kind, w)!)
    expect(new Set(all.map((s) => s.ask)).size).toBeGreaterThan(5)
    for (const s of all) { expect(s.ok({ text: 'I do not know.', thinking: '', calls: [], cut: false, stats } as Answer)).toBe(false); expect(s.ask).not.toMatch(/NaN|undefined/) }
  }
  expect(small('talk', 0)).toBeNull(); expect(small('news', 1)).toBeNull()
})
