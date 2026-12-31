import { describe, expect, it } from 'vitest'
import { FEW, fewOf } from '../src/renderer/src/lib/few.ts'

const models = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => ({ id })), ids = (all: { id: string }[]): string => all.map((m) => m.id).join('')
const used = (all: string): { modelId: string; updatedAt: string }[] => [...all].map((modelId, i) => ({ modelId, updatedAt: `2026-12-${String(10 + i)}` }))

describe('the few models of the small menu', () => {
  it('begins with the one that answers, then those used last, then those used most', () => {
    // f was used most, but long ago. Last were h, g and e.
    expect(ids(fewOf(models, used('ffffegh'), 'b'))).toBe('bhgef')
  })
  it('fills up with what else is there and never grows', () => {
    expect(ids(fewOf(models, [], null))).toBe('abcde'); expect(ids(fewOf(models, used('gz'), 'g'))).toBe('gabcd')
    expect(fewOf(models, used('abcdefgh'), 'a')).toHaveLength(FEW); expect(ids(fewOf(models.slice(0, 2), used('b'), null))).toBe('ba')
  })
})
