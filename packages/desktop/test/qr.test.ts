import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { qr } from '../src/renderer/src/lib/qr.ts'

/** Length, mask, size and digest of the picture, made with another encoder (qrcode-terminal). */
const OTHER: [number, number, number, string][] = [[14, 0, 21, '78e16f97f0c844c0c5bab378'], [26, 1, 25, '3b6750f83b69513c9950212a'], [37, 2, 29, '53c2322451ca5b0af5740869'], [37, 5, 29, '6ed8fa0135ac682bb3d3df1f'], [62, 3, 33, '6be501425c6a0bc1f052a479'], [84, 6, 37, '9c9ac6a7f98f8b63a5640333'], [106, 4, 41, 'ef43007df03c7a4f9fb88bbd'], [106, 7, 41, '4c608150fdc26002082f71cb']]
const text = (n: number): string => 'https://192.168.1.23:47615/#ABCD-EFGH'.repeat(4).slice(0, n)

describe('the code to scan', () => {
  it('is the same as from another encoder, in every size', () => {
    for (const [n, mask, size, digest] of OTHER) { const m = qr(text(n), mask); expect(m).toHaveLength(size); expect(createHash('sha256').update(m.flat().map(Number).join('')).digest('hex').slice(0, 24), `${n} ${mask}`).toBe(digest) }
  })
  it('chooses a mask by itself, and refuses what does not fit', () => {
    const own = JSON.stringify(qr(text(37)))
    expect(Array.from({ length: 8 }, (_, i) => JSON.stringify(qr(text(37), i)))).toContain(own)
    expect(() => qr('x'.repeat(107))).toThrow(/too long/)
  })
})
