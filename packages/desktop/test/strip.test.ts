import { describe, expect, it } from 'vitest'
import { strip } from '../src/renderer/src/lib/strip.ts'

const WIDE = [104, 72, 158, 96, 80, 138, 88, 76], GAP = 38, s = strip(WIDE, GAP)
describe('the strip of topics', () => {
  it('keeps the same room between two words, everywhere and also in between', () => {
    for (let place = -11; place < 19; place += 0.37) {
      const stand = WIDE.map((w, i) => ({ from: s.from(i, place) - w / 2, to: s.from(i, place) + w / 2 })).sort((a, b) => a.from - b.from)
      for (let i = 1; i < stand.length; i++) expect(stand[i]!.from - stand[i - 1]!.to).toBeCloseTo(GAP, 6)
    }
  })
  it('puts the chosen word in the middle, in every round', () => {
    for (let i = -17; i < 25; i++) expect(s.from(((i % 8) + 8) % 8, i)).toBeCloseTo(0, 6)
  })
  it('finds the place again from a distance', () => {
    for (let place = -9.9; place < 20; place += 0.21) expect(s.back(s.where(place))).toBeCloseTo(place, 6)
  })
  it('takes the short way around', () => { expect([1, 7, 4, -1, 9, -7, 0].map(s.near)).toEqual([1, -1, 4, -1, 1, 1, 0]) })
})
