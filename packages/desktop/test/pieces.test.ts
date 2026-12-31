import { describe, expect, it } from 'vitest'
import { inPieces } from '../src/renderer/src/lib/pieces.ts'

describe('a long speech', () => {
  it('goes in pieces cut between words, and nothing is lost', () => {
    const text = 'seventeen letters '.repeat(3_000).trim(), all = inPieces(text)
    expect(all.length).toBeGreaterThan(2); expect(all.every((p) => p.length <= 18_000)).toBe(true)
    expect(all.join(' ')).toBe(text)
    expect(inPieces('x'.repeat(40), 16).map((p) => p.length)).toEqual([16, 16, 8])
    expect(inPieces('  ')).toEqual([])
  })
})
