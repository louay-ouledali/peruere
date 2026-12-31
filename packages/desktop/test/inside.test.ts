import { describe, expect, it, vi } from 'vitest'

// The window keeps a few things there, and asks for them as soon as it is read.
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); vi.stubGlobal('window', { bridge: {} })
const { partAt, placesOf, plain } = await import('../src/renderer/src/lib/inside.ts')

describe('Ctrl F', () => {
  it('finds words in any case, over a line end that is only a blank on the screen, and never twice at the same place', () => {
    expect(placesOf('Price, price and PRICES', 'price')).toEqual([0, 7, 17]); expect(placesOf('the cheapest\nfirst', 'Cheapest first')).toEqual([4]); expect(placesOf('aaaa', 'aa')).toEqual([0, 2])
    expect(placesOf('one\0two', 'one two')).toEqual([]); expect(placesOf('anything', '')).toEqual([]); expect(placesOf('a b', ' ')).toEqual([]); expect(placesOf('x x x', 'x', 2)).toEqual([0, 2])
  })
  it('keeps the length of the text, so a place stays the same place', () => {
    for (const t of ['İstanbul is far', 'STRASSE Straße', 'a\tb\u00a0c', '😀 Smile']) expect(plain(t).length).toBe(t.length)
    expect(placesOf('İİ price', 'Price')).toEqual([3])
  })
  it('knows in which part a place lies', () => { expect([0, 4, 5, 9, 10, 99].map((x) => partAt([0, 5, 10], x))).toEqual([0, 0, 1, 1, 2, 2]); expect(partAt([0], 3)).toBe(0) })
})
