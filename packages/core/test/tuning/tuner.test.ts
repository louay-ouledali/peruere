import { describe, expect, it } from 'vitest'
import { fit, locks, suggest } from '../../src/tuning/tuner.ts'
import { rooms, usableCard } from '../../src/tuning/place.ts'
import { catalog } from '../../src/store/catalog.ts'
import { AMD, BIG, CATALOG, DENSE1, DENSE12, DENSE27, DENSE4, LAPTOP, MAC, MOE35, OFFICE, OLD_PC } from './samples.ts'

const near = (value: number, target: number, share: number): void => { expect(value).toBeGreaterThan(target * (1 - share)); expect(value).toBeLessThan(target * (1 + share)) }

describe('speed estimates match what was measured on the laptop', () => {
  it('4B on the card: 122 tokens/s written, 5,003 read', () => { const s = fit(DENSE4, LAPTOP).speed; near(s.write, 122, 0.15); near(s.read, 5_003, 0.2) })
  it('12B on the card: 59 written, 2,047 read', () => { const s = fit(DENSE12, LAPTOP).speed; near(s.write, 59, 0.15); near(s.read, 2_047, 0.2) })
  it('35B mixture of experts, split: 55 to 70 written, about 1,050 read', () => { const f = fit(MOE35, LAPTOP); expect(f.placement).toBe('split'); near(f.speed.write, 62, 0.3); near(f.speed.read, 1_050, 0.35) })
  it('a measured speed replaces the estimate', () => { const s = { read: 1, write: 2, from: 'measured' as const }; expect(fit(DENSE4, LAPTOP, {}, { get: () => s }).speed).toEqual(s) })
})

describe('placement', () => {
  it('never plans more than the card or the RAM can hold', () => {
    for (const hw of [LAPTOP, OLD_PC, OFFICE, AMD, BIG, MAC]) for (const m of CATALOG) for (const contextTokens of [8_192, 32_768, 131_072, 262_144]) {
      const f = fit(m, hw, { contextTokens })
      if (f.placement === 'none') continue
      const room = rooms(hw, usableCard(hw))
      const { modelOnCard, contextOnCard, workOnCard, modelInRam, contextInRam, onDisk } = f.memory
      expect(modelOnCard + contextOnCard + workOnCard).toBeLessThanOrEqual(room.card + 1)
      expect(modelInRam + contextInRam).toBeLessThanOrEqual((usableCard(hw)?.shared ? room.card : room.ram) + 1)
      const { denseBytes, expertBytes, lookupBytes } = m.layout
      expect(modelOnCard + modelInRam + onDisk).toBeCloseTo(denseBytes + expertBytes + lookupBytes, -2)
      expect(Object.values(f.memory).every((v) => v >= 0)).toBe(true)
      expect(f.speed.write).toBeGreaterThan(0)
      expect(f.speed.read).toBeGreaterThan(0)
    }
  })
  it('limits the RAM of a mixture of experts, so other programs keep theirs', () => { const f = fit(MOE35, LAPTOP); near(f.tuning.ramLimitBytes!, 14e9, 0.05); expect(f.memory.modelInRam).toBeLessThanOrEqual(f.tuning.ramLimitBytes!) })
  it('limits the RAM of an ordinary model that is split, or Windows would keep the whole file in it', () => {
    const f = fit(DENSE27, LAPTOP), needed = f.memory.modelInRam + f.memory.contextInRam
    expect(f.tuning.ramLimitBytes!).toBeGreaterThan(needed + 3e9)
    expect(f.tuning.ramLimitBytes!).toBeLessThan(needed + 4e9)
    expect(fit(DENSE4, LAPTOP).tuning.ramLimitBytes).toBeNull()
    expect(fit(DENSE27, LAPTOP, { ramLimitBytes: null }).tuning.ramLimitBytes).toBeNull()
  })
  it('leaves the table of words in the RAM, so a model with a large one still fits on the card', () => {
    // Muse Glimmer 1.5 30B in 3 bits: 12.6 GB, of which 2.7 GB only look up words. Measured on the laptop: all of it on the card, 11.2 GB in use.
    const layout = { layers: 52, expertBytes: 0, lookupBytes: 0, denseBytes: 12_627_774_976 }, plain = { ...DENSE27, layout, kvBytesPerToken: 13_312, kvFixedBytes: 163_577_856 }, words = { ...plain, layout: { ...layout, wordBytes: 2_689_662_976 } }
    expect(fit(plain, LAPTOP).placement).toBe('split')
    const f = fit(words, LAPTOP); expect(f.placement).toBe('card'); expect(f.memory.modelInRam).toBe(2_689_662_976); expect(f.memory.modelOnCard).toBe(12_627_774_976 - 2_689_662_976)
    // It costs memory but no time: the same as a model without that table.
    const without = fit({ ...plain, layout: { ...layout, denseBytes: layout.denseBytes - 2_689_662_976 } }, LAPTOP); expect(f.speed).toEqual(without.speed)
    // Nothing changes on a computer whose card and RAM are one, or without a card.
    expect(fit(words, MAC).memory).toEqual(fit(plain, MAC).memory); expect(fit(words, OFFICE).memory).toEqual(fit(plain, OFFICE).memory)
  })
  it('uses the processor when there is no card, and ignores a small shared chip', () => { expect(fit(DENSE1, OLD_PC).placement).toBe('processor'); expect(fit(DENSE4, OFFICE).placement).toBe('processor') })
  it('uses the shared memory of an Apple computer as a card', () => { expect(fit(DENSE12, MAC).placement).toBe('card') })
  it('splits an ordinary model that is a little too big, and refuses one that is far too big', () => { expect(fit(DENSE27, LAPTOP).placement).toBe('split'); expect(fit(DENSE27, OLD_PC).placement).toBe('none') })
  it('keeps the value the user chose', () => { const t = fit(MOE35, LAPTOP, { ramLimitBytes: 10e9, batchTokens: 1_024, threads: 4 }).tuning; expect([t.ramLimitBytes, t.batchTokens, t.threads]).toEqual([10e9, 1_024, 4]) })
  it('uses the thread count that was fastest on the laptop', () => { expect(fit(MOE35, LAPTOP).tuning.threads).toBe(8) })
})

describe('locks', () => {
  const grid = (m: typeof MOE35, hw: typeof LAPTOP, patience: 'fast' | 'balanced' | 'patient', overload = false) => {
    const g = locks(m, hw, { patience, overload })
    return (effort: string, context: number) => g.cells.find((c) => c.effort === effort && c.contextTokens === context)!
  }
  it('locks maximum effort with the largest window, but opens each one alone', () => {
    const at = grid(MOE35, LAPTOP, 'balanced')
    expect(at('max', 262_144).state).toBe('slow')
    expect(at('low', 262_144).state).toBe('open')
  })
  it('says why and what to do', () => { const c = grid(MOE35, LAPTOP, 'balanced')('max', 262_144); expect(c.reason).toMatch(/could take about \d+ minutes/); expect(c.reason).toMatch(/Choose .*“Go past the limits” under Computer/) })
  it('overload opens what is slow, never what cannot work', () => {
    const at = grid(MOE35, LAPTOP, 'balanced', true)
    expect(at('max', 262_144).state).toBe('open')
    expect(at('max', 8_192).state).toBe('no-room')
    expect(grid(DENSE27, OLD_PC, 'patient', true)('low', 8_192).state).toBe('no-memory')
  })
  it('more patience never locks more', () => {
    for (const m of CATALOG) for (const hw of [LAPTOP, OLD_PC, OFFICE, AMD]) {
      const open = (p: 'fast' | 'balanced' | 'patient') => locks(m, hw, { patience: p, overload: false }).cells.filter((c) => c.state === 'open').length
      expect(open('balanced')).toBeGreaterThanOrEqual(open('fast'))
      expect(open('patient')).toBeGreaterThanOrEqual(open('balanced'))
    }
  })
  it('a bigger window never waits less', () => {
    const g = locks(MOE35, LAPTOP, { patience: 'patient', overload: false })
    for (const e of g.efforts) { const s = g.cells.filter((c) => c.effort === e && c.seconds !== null).map((c) => c.seconds!); expect([...s].sort((a, b) => a - b)).toEqual(s) }
  })
})

describe('suggestions', () => {
  const ids = (hw: typeof LAPTOP, p: 'fast' | 'balanced' | 'patient' = 'balanced') => suggest(CATALOG, hw, p).map((s) => `${s.role}:${s.specId}`)
  it('gives the laptop a quick one that answers first and the big mixture of experts for hard tasks', () => { expect(ids(LAPTOP).slice(0, 2)).toEqual(['default:dense-12b', 'strong:moe-35b']) })
  it('always has something for an old computer without a card', () => { expect(ids(OLD_PC)[0]).toMatch(/^default:dense-(1b|4b)$/); expect(ids(OLD_PC, 'fast')[0]).toBe('default:dense-1b') })
  it('suggests nothing that does not fit the disk', () => { expect(suggest(CATALOG, { ...LAPTOP, disks: [{ ...LAPTOP.disks[0]!, freeBytes: 2e9 }] }, 'balanced').map((s) => s.specId)).toEqual(['dense-1b']); expect(suggest(CATALOG, { ...LAPTOP, disks: [] }, 'balanced')).toEqual([]) })
  it.each([['laptop', LAPTOP], ['old', OLD_PC], ['office', OFFICE], ['amd', AMD], ['big', BIG], ['mac', MAC]] as const)('proposes sensible models of the real store: %s', (_, hw) => {
    const specs = new Map(catalog().map((m) => [m.id, m]))
    for (const patience of ['fast', 'balanced', 'patient'] as const) {
      const list = suggest(catalog(), hw, patience)
      expect(list[0]?.role).toBe('default')
      for (const s of list) {
        const m = specs.get(s.specId)!
        const weight = m.files.reduce((n, f) => n + f.bytes, 0)
        if (s.role === 'default') expect(m.strengths).toContain('chat'); else if (s.role === 'strong') expect(m.strengths.some((x) => x === 'reasoning' || x === 'chat')).toBe(true)
        if (s.role === 'default') { expect(weight).toBeLessThanOrEqual(8e9); expect(s.fit.placement).not.toBe('split') }
        expect(s.fit.memory.onDisk - m.layout.lookupBytes).toBeLessThanOrEqual(m.layout.expertBytes * 0.1)
      }
    }
  })
  // Who answers first, and who gets what is hard, on ordinary computers.
  const card = (gb: number, bandwidth: number) => [{ id: 'x', name: 'Card', vendor: 'nvidia' as const, vramBytes: gb * 2 ** 30, shared: false, driver: null, bandwidth }] as never
  it.each([
    ['no card, 8 GB', 8, [], 'gemma-4-e4b', null], ['no card, 16 GB', 16, [], 'gemma-4-e4b', null], ['no card, 32 GB', 32, [], 'gemma-4-e4b', 'qwen4-35b'],
    ['a card with 6 GB', 16, card(6, 336e9), 'gemma-4-e4b', 'gemma-4-12b'], ['a card with 8 GB', 32, card(8, 448e9), 'ornith-1.5-9b', 'bonsai-2.5-27b'], ['a card with 12 GB', 32, card(12, 672e9), 'gemma-4-12b', 'muse-glimmer-1.5-30b-3bit'],
    ['a card with 16 GB', 32, card(16, 896e9), 'gemma-4-12b', 'muse-glimmer-1.5-30b-3bit'], ['a card with 24 GB', 64, card(24, 1_000e9), 'gemma-4-12b', 'muse-glimmer-1.5-30b'],
  ] as const)('finds the two for %s', (_, ram, gpus, first, strong) => {
    const list = suggest(catalog(), { ...AMD, memory: { ...AMD.memory, totalBytes: ram * 2 ** 30, freeBytes: ram * 0.6 * 2 ** 30 }, gpus: [...gpus] }, 'balanced'), by = (r: string) => list.find((s) => s.role === r)
    expect([by('default')?.specId, by('strong')?.specId ?? null]).toEqual([first, strong])
    expect(by('default')!.fit.placement).not.toBe('split'); expect(by('default')!.fit.speed.write).toBeGreaterThanOrEqual(20); expect(by('default')!.fit.tuning.contextTokens).toBeGreaterThanOrEqual(32_768)
  })
})
