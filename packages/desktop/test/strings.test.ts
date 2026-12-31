import { describe, expect, it } from 'vitest'
import { cutWords } from '../src/renderer/src/lib/format.ts'
import { swing, turnAt } from '../src/renderer/src/talk/turns.ts'

describe('the strings of the logo in a talk', () => {
  it('turn as the ring does everywhere: right, back, left, back', () => {
    expect([0, 0.25, 0.5, 0.75, 1].map(turnAt)).toEqual([0, 90, 0, -90, 0])
    // It never jumps.
    for (let i = 0; i < 1_000; i++) expect(Math.abs(turnAt((i + 1) / 1_000) - turnAt(i / 1_000))).toBeLessThan(2.5)
  })
  it('are fixed at both stars, lie still in silence, and never swing out of the picture', () => {
    let far = 0
    for (let t = 0; t < 20; t += 0.05) for (const side of [-1, 1]) {
      expect(swing(0, t, 1, side)).toBeCloseTo(0); expect(swing(1, t, 1, side)).toBeCloseTo(0); expect(swing(0.4, t, 0, side)).toBeCloseTo(0)
      for (let at = 0.05; at < 1; at += 0.05) far = Math.max(far, Math.abs(swing(at, t, 1, side)))
    }
    // The picture has 203 of 1,700 around the ring. A string swings at most 48 times this far, or 84 when it is small.
    expect(far * 48).toBeLessThan(203)
  })
})
describe('an answer that was cut off', () => {
  it('says what the model knows of it', () => {
    expect(cutWords({})).toBe(''); expect(cutWords({ heard: 'Once' })).toMatch(/only knows the part you heard/); expect(cutWords({ heard: '' })).toMatch(/before it spoke/)
  })
})
