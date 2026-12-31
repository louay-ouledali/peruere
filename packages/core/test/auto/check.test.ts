import { describe, expect, it } from 'vitest'
import { Cards, type Kept } from '../../src/auto/card.ts'
import { Check, sections, SECTION_MS, type CheckOptions, type Step } from '../../src/auto/check.ts'
import type { Answer } from '../../src/engine/engine.ts'

const has = { heat: true, thinking: true, tools: true }
function made(more: Partial<CheckOptions> = {}) {
  let disk: Kept | null = null, now = 1_000
  const cards = new Cards({ read: () => null, write: (k) => { disk = k }, now: () => now })
  const answer: Answer = { text: '', thinking: '', calls: [], cut: false, stats: {} as Answer['stats'] }
  const check = new Check({ cards, model: 'g', setup: 's', ask: async () => answer, measure: async () => ({ tokens: 100, writePerSecond: 20 }), heat: async () => 60, heatLimit: 87,
    ram: () => ({ free: 8, total: 32 }), wait: async () => { now += 5_000 }, after: () => new AbortController().signal, now: () => now, random: () => 0, ...more })
  const steps: Step[] = []
  return { check, cards, steps, kept: (): Kept['cases'] => disk?.cases ?? [], on: (s: Step): void => { steps.push(s) }, pass: (ms: number): void => { now += ms } }
}
const never = new AbortController().signal

describe('the test the user starts', () => {
  it('offers what can be tested, the unknown first, and never quality', () => {
    const t = made()
    expect(sections(t.cards.card('g'), has).map((s) => s.area)).toEqual(['speed', 'memory', 'heat', 'thinking', 'tools', 'safety'])
    expect(sections(t.cards.card('g'), { heat: false, thinking: false, tools: false }).map((s) => s.area)).toEqual(['speed', 'memory'])
    t.cards.add({ at: 1, model: 'g', setup: 's', writePerSecond: 20 })
    expect(sections(t.cards.card('g'), has).at(-1)!.area).toBe('speed')
    for (const s of sections(t.cards.card('g'), has)) expect(s.minutes).toBeLessThanOrEqual(3)
  })
  it('runs a section and writes its own cases', async () => {
    const t = made()
    await t.check.run(['speed', 'safety'], never, t.on)
    expect(t.kept().filter((c) => c.writePerSecond === 20 && c.own)).toHaveLength(8)
    expect(t.kept().filter((c) => c.safe !== undefined)).toHaveLength(8)
    expect(t.steps.at(-1)).toEqual({ area: 'safety', done: 8, of: 8 })
  })
  it('waits for a warm card, and gives up after three minutes', async () => {
    const t = made({ heat: async () => 85 })
    await t.check.run(['speed'], never, t.on)
    expect(t.steps).toEqual([{ area: 'speed', done: 0, of: 8, waiting: true }])
    expect(t.kept()).toEqual([])
  })
  it('starts no task when the time of a section is over', async () => {
    const t: ReturnType<typeof made> = made({ measure: async () => { t.pass(SECTION_MS); return { writePerSecond: 20 } } })
    await t.check.run(['speed'], never, t.on)
    expect(t.kept()).toHaveLength(1)
  })
  it('stops at once, and keeps nothing that was half done', async () => {
    const stop = new AbortController()
    const t = made({ measure: async () => { stop.abort(); return { writePerSecond: 20 } } })
    await t.check.run(['speed', 'memory'], stop.signal, t.on)
    expect(t.kept()).toEqual([])
    expect(t.steps).toEqual([])
  })
  it('stops everything when the screen went dark', async () => {
    const t = made({ ask: async () => ({ text: '', thinking: '', calls: [], cut: false, stats: { dark: true } as Answer['stats'] }) })
    await t.check.run(['memory', 'speed'], never, t.on)
    expect(t.kept()).toEqual([])
  })
})
