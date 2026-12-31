import { describe, expect, it } from 'vitest'
import { stateText, STROKES, strokes } from '../src/renderer/src/lib/gauge.ts'

const GB = 2 ** 30, at = (total: number, free: number, own: number): { own: number; other: number } => strokes({ ramTotal: total * GB, ramFree: free * GB, engineRam: own * GB })

describe('the RAM at the bottom left', () => {
  it('shares the strokes between the model and everything else', () => {
    expect(at(32, 14, 0)).toEqual({ own: 0, other: 18 })
    expect(at(32, 6, 19)).toEqual({ own: 19, other: 7 })
    expect(at(64, 32, 16)).toEqual({ own: 8, other: 8 })
  })
  it('shows what is small, and never more than there is', () => {
    expect(at(32, 20, 0.2)).toEqual({ own: 1, other: 12 })
    const full = at(8, 0, 7.9); expect(full.own + full.other).toBe(STROKES)
    expect(at(32, 0, 40)).toEqual({ own: STROKES, other: 0 })
    expect(at(0, 0, 0)).toEqual({ own: 0, other: 0 })
  })
  it('says how it is with the model', () => {
    expect(stateText('stopped', 'the model')).toBe('No model loaded')
    expect(stateText('starting', 'Qwen4 35B')).toBe('Loading Qwen4 35B')
    expect(stateText('ready', 'Qwen4 35B')).toBe('Qwen4 35B is loaded')
    expect(stateText('failed', 'Qwen4 35B')).toBe('The model stopped')
  })
})
