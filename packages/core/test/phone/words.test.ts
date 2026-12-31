import { expect, it } from 'vitest'
import { forOlder } from '../../src/phone/words.ts'

it('gives an older app only words it knows, and leaves everything else alone', () => {
  const now = { session: { effort: 'short', title: 'short' }, grid: { efforts: ['off', 'short', 'high'], cells: [{ effort: 'short', seconds: 1 }, { effort: 'high', seconds: 9 }, null] }, calls: [{ tool: 'x', input: { effort: 'short' } }], n: null }
  expect(forOlder(now)).toEqual({ session: { effort: 'off', title: 'short' }, grid: { efforts: ['off', 'high'], cells: [{ effort: 'high', seconds: 9 }, null] }, calls: [{ tool: 'x', input: { effort: 'short' } }], n: null })
  expect(now.session.effort).toBe('short')
})
