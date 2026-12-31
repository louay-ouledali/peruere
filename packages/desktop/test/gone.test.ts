import { describe, expect, it } from 'vitest'
import { awaySince, LONG } from '../src/renderer/src/lib/gone.ts'

describe('since when nobody was here', () => {
  const at = Date.parse('2026-12-29T09:00:00Z')
  it('counts only a long time', () => {
    expect(awaySince(at, at + LONG)).toBe(at)
    expect(awaySince(at, at + LONG - 1)).toBeNull()
  })
  it('says nothing on the first day, or when the clock was set back', () => {
    expect(awaySince(null, at)).toBeNull()
    expect(awaySince(at, at - 5 * LONG)).toBeNull()
  })
})
