import { describe, expect, it } from 'vitest'
import { ALONE, angleAt, COMES, COMING, MIDDLE, ROUND, Turn } from '../src/main/turn.ts'

describe('the ring in the taskbar', () => {
  it('turns right, back, left and back', () => {
    expect([0, 0.25, 0.5, 0.75, 0.999].map((x) => Math.round(angleAt(x * ROUND)) + 0)).toEqual([0, 90, 0, -90, 0])
    expect(angleAt(0.125 * ROUND)).toBeGreaterThan(30); expect(angleAt(0.625 * ROUND)).toBeLessThan(-30)
    for (let t = 0; t < 2 * ROUND; t += 10) expect(Math.abs(angleAt(t))).toBeLessThanOrEqual(90)
  })
  it('is gone until something loads, and leaves only from the top', () => {
    const t = new Turn(false)
    expect(t.at(5_000)).toBe(ALONE)
    t.set(true, 10_000)
    expect(t.at(10_000)).toBe(COMING); expect(t.at(10_299)).toBe(COMING + COMES - 1); expect(t.at(10_300)).toBe(MIDDLE); expect(t.at(10_300 + ROUND / 4)).toBe(MIDDLE + 18)
    // Ended in the middle of a turn: it goes back first.
    t.set(false, 10_300 + ROUND / 4)
    expect(t.at(10_301 + ROUND / 4)).toBe(MIDDLE + 18); expect(t.at(10_299 + ROUND / 2)).toBe(MIDDLE); expect(t.at(10_300 + ROUND / 2)).toBe(COMING + COMES - 1); expect(t.at(10_600 + ROUND / 2)).toBe(ALONE)
  })
  it('goes on when the next thing loads before it left', () => {
    const t = new Turn(false)
    t.set(true, 0); t.set(false, 1_000); t.set(true, 1_100)
    expect(t.at(300 + ROUND * 5.25)).toBe(MIDDLE + 18)
    t.set(false, 300 + ROUND * 5.25); expect(t.at(700 + ROUND * 5.5)).toBe(ALONE)
    t.set(true, 90_000); expect(t.at(90_000)).toBe(COMING)
  })
  it('only shows for someone who wants no motion, and goes at once', () => {
    const t = new Turn(true)
    t.set(true, 0); for (let n = 300; n < 9_000; n += 100) expect(t.at(n)).toBe(MIDDLE)
    t.set(false, 9_000); expect(t.at(9_300)).toBe(ALONE)
  })
  it('is short when the loading was', () => {
    const t = new Turn(false)
    t.set(true, 0); t.set(false, 100); expect(t.at(299)).toBeGreaterThanOrEqual(COMING); expect(t.at(600)).toBe(ALONE)
  })
})
