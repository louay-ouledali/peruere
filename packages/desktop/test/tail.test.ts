import { expect, test, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
const { earlier, FIRST } = await import('../src/renderer/src/lib/tail.ts')

test('a long chat brings its earlier messages in growing steps, down to the first one', () => {
  const count = 3_000, steps: number[] = []
  for (let from = count - FIRST; from; from = earlier(from, count)) steps.push(count - from)
  expect(steps.slice(0, 5)).toEqual([60, 120, 240, 480, 960])
  expect(steps.length).toBeLessThan(12)
  expect(earlier(10, 70)).toBe(0)
})
