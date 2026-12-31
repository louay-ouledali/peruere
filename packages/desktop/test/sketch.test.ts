import { describe, expect, it } from 'vitest'
import { add, back, canForward, clear, empty, forward, fromJSON, INKS, MOST_STROKES, paint, point, RUBBER, segments, strokes, toJSON, widthAt, type Pen, type Stroke } from '../src/renderer/src/lib/sketch.ts'

const line = (x: number, c: string = INKS[0][1]): Stroke => ({ c, w: 5, p: [x, 0, 0.5, x + 10, 10, 0.5] })

describe('the sheet to draw on', () => {
  it('takes strokes back and forward, also the emptying', () => {
    let s = add(add(empty(100, 100), line(1)), line(2))
    s = clear(s); expect(strokes(s)).toEqual([])
    s = back(s); expect(strokes(s)).toEqual([line(1), line(2)])
    s = back(s); expect(strokes(s)).toEqual([line(1)]); expect(canForward(s)).toBe(true)
    s = forward(forward(s)); expect(strokes(s)).toEqual([])
    s = add(back(back(s)), line(3)); expect(canForward(s)).toBe(false); expect(strokes(s)).toEqual([line(1), line(3)])
    expect(clear(empty())).toEqual(empty()); expect(back(empty())).toEqual(empty())
  })
  it('holds 5000 strokes and no more', () => {
    let s = empty()
    for (let i = 0; i < MOST_STROKES; i++) s = add(s, line(i))
    expect(add(s, line(0))).toBe(s)
    expect(strokes(add(clear(s), line(7)))).toEqual([line(7)])
  })
  it('leaves out points that hardly moved and keeps the pressure in bounds', () => {
    const p: number[] = []
    expect(point(p, 1.234, 2, 2)).toBe(true); expect(point(p, 2, 2, 0.5)).toBe(false); expect(point(p, 5, 2, 0.5)).toBe(true)
    expect(p).toEqual([1.2, 2, 1, 5, 2, 0.5])
  })
  it('makes a smooth line through the middles, broader where pressed, and the rubber broad and white', () => {
    const s: Stroke = { c: INKS[0][1], w: 5, p: [0, 0, 0.5, 10, 0, 1, 10, 10, 0.5] }, got = segments(s)
    expect(got.map((g) => [g.from, g.by, g.to])).toEqual([[[0, 0], [0, 0], [5, 0]], [[5, 0], [10, 0], [10, 5]], [[10, 5], [10, 10], [10, 10]]])
    expect(got[1]!.width).toBeGreaterThan(got[0]!.width); expect(widthAt({ c: RUBBER, w: 5 }, 1)).toBe(20)
    const drawn: string[] = [], pen = { beginPath() {}, moveTo() {}, quadraticCurveTo(this: { strokeStyle: string }) { drawn.push(`curve ${this.strokeStyle}`) }, stroke() {}, arc() { drawn.push('dot') }, fill() {}, strokeStyle: '', fillStyle: '', lineWidth: 0, lineCap: 'butt' } as unknown as Pen
    paint(pen, { c: RUBBER, w: 2, p: [1, 1, 0.5] }); paint(pen, { ...s, c: RUBBER }, 2)
    expect(drawn).toEqual(['dot', 'curve #ffffff'])
  })
  it('comes back from its own words and drops what is wrong', () => {
    const s = add(add(empty(300, 200), line(1)), line(2, RUBBER))
    expect(strokes(fromJSON(toJSON(s)))).toEqual(strokes(s)); expect(fromJSON(toJSON(s))).toMatchObject({ w: 300, h: 200 })
    for (const text of [undefined, '', 'no', 'null', '{"strokes":3}']) expect(strokes(fromJSON(text))).toEqual([])
    expect(strokes(fromJSON(JSON.stringify({ strokes: [null, { c: 'url(x)', w: 1, p: [1, 1, 1] }, { c: RUBBER, w: 1, p: [1, 1] }, { c: RUBBER, w: 1, p: ['1', 1, 1] }, line(4)] })))).toEqual([line(4)])
  })
})
