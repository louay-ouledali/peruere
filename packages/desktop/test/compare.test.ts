import { describe, expect, it } from 'vitest'
import { byKey, frameOf, placeAt } from '../src/renderer/src/lib/compare.ts'

describe('two pictures on each other', () => {
  it('puts the handle under the pointer and never past an end', () => {
    expect([placeAt(150, 100, 200), placeAt(0, 100, 200), placeAt(900, 100, 200), placeAt(5, 0, 0)]).toEqual([0.25, 0, 1, 0.5])
  })
  it('moves it with the keys', () => {
    expect([byKey(0.5, 'ArrowLeft', false), byKey(0.5, 'ArrowRight', true), byKey(0, 'ArrowLeft', false), byKey(0.99, 'ArrowUp', false), byKey(0.4, 'Home', false), byKey(0.4, 'End', false), byKey(0.4, 'a', false)]).toEqual([0.48, 0.6, 0, 1, 0, 1, null])
  })
  it('gives pictures of different sizes one frame', () => {
    expect(frameOf({ w: 512, h: 512 }, { w: 2048, h: 1024 }, 600)).toEqual({ width: 1200, ratio: 2 })
    expect(frameOf({ w: 800, h: 600 }, { w: 400, h: 300 }, 900)).toEqual({ width: 800, ratio: 4 / 3 })
    expect(frameOf({ w: 300, h: 600 }, null, 900)).toEqual({ width: 300, ratio: 0.5 })
    expect(frameOf(null, { w: 0, h: 0 }, 900)).toBeNull()
  })
})
