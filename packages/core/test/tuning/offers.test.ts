import { expect, it } from 'vitest'
import type { GgufFacts, Hardware, ModelSpec, Patience } from '@app/shared'
import type { Found } from '../../src/shelf.ts'
import { offers } from '../../src/tuning/offers.ts'
import { BIG, LAPTOP, OLD_PC } from './samples.ts'

type Size = [quant: string, dense: number, experts?: number, more?: object]
const found = (sizes: Size[]): Found => ({
  repo: 'a/b', name: 'B', by: 'a', known: false, downloads: 0, likes: 0, updatedAt: null, license: null, gated: false, url: '', revision: '', pictures: false,
  options: sizes.map(([quant, denseBytes, expertBytes = 0, more = {}]) => {
    const layout: ModelSpec['layout'] = { layers: 40, denseBytes, expertBytes, lookupBytes: 0 }
    const facts: GgufFacts = { arch: 'x', name: null, quant, paramsB: 30, layers: 40, contextMax: 131_072, expertCount: expertBytes ? 128 : 0, layout, kvBytesPerToken: 20_000, kvFixedBytes: 0, hasChatTemplate: true, drafts: false }
    return { id: quant, quant, bytes: denseBytes + expertBytes, files: [], facts, installed: false, downloadId: quant, ...more }
  }),
})
const best = (sizes: Size[], hw: Hardware = LAPTOP, patience: Patience = 'balanced'): string | null => offers(found(sizes), hw, patience).best

it('takes the largest size that is fast enough', () => {
  const sizes: Size[] = [['Q2_K', 3e9], ['Q4_K_M', 5e9], ['Q8_0', 9e9], ['Q9', 60e9]]
  expect(best(sizes)).toBe('Q8_0')
  expect(offers(found(sizes), LAPTOP, 'balanced').options.at(-1)!.fit!.placement).toBe('none')
})
it('avoids experts on the disk when a smaller size does without', () => {
  const sizes: Size[] = [['Q3_K_M', 2e9, 14e9], ['Q4_K_M', 2.5e9, 20e9], ['Q8_0', 3e9, 60e9]]
  const all = offers(found(sizes), LAPTOP, 'patient')
  expect(all.options[2]!.fit!.memory.onDisk).toBeGreaterThan(1e9)
  expect(all.best).toBe('Q4_K_M')
  expect(best([['Q8_0', 3e9, 60e9]], LAPTOP, 'patient')).toBeNull()
})
it('does not propose unshortened numbers next to a shorter size', () => {
  expect(best([['Q4_K_M', 1e9], ['Q8_0', 2e9], ['BF16', 4e9]], BIG)).toBe('Q8_0')
  expect(best([['F16', 4e9]], BIG)).toBe('F16')
})
it('goes one pace down instead of straight to the poorest size', () => {
  const sizes: Size[] = [['Q1', 12e9], ['Q4_K_M', 18e9]]
  const speeds = offers(found(sizes), BIG, 'fast').options.map((o) => o.fit!.speed.write)
  expect(speeds[0]).toBeGreaterThan(speeds[1]!)
  // Neither reaches the 40 of "fast" on a card with 12 GB, and both reach the pace below it.
  const slow = offers(found([['Q1', 10.8e9], ['Q2_K', 11.2e9]]), LAPTOP, 'fast')
  const [a, b] = slow.options.map((o) => o.fit!.speed.write)
  expect([a! < 40, a! > b!, b! >= 20]).toEqual([true, true, true])
  expect(slow.best).toBe('Q2_K')
})
it('leaves out what has a problem, what does not fit and what fills the disk', () => {
  expect(best([['Q4_K_M', 3e9], ['Q8_0', 5e9, 0, { problem: 'x' }], ['Q6_K', 4e9, 0, { facts: null }]])).toBe('Q4_K_M')
  expect(best([['Q8_0', 30e9]], OLD_PC)).toBeNull()
  const full: Hardware = { ...LAPTOP, disks: [{ ...LAPTOP.disks[0]!, freeBytes: 6e9 }] }
  expect(best([['Q4_K_M', 3e9], ['Q8_0', 5e9]], full)).toBe('Q4_K_M')
  expect(best([['Q4_K_M', 3e9], ['Q8_0', 5e9, 0, { installed: true }]], full)).toBe('Q8_0')
  expect(best([])).toBeNull()
})
