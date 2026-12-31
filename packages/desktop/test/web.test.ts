import { describe, expect, it, vi } from 'vitest'
vi.mock('../src/renderer/src/lib/client.ts', () => ({ client: { on: () => () => {}, ask: async () => null } }))
const { around, citedIn, citeNumbers, dots, minutesText, moved, shownOf, sourcesOf, squaresIn } = await import('../src/renderer/src/lib/web.ts')

const source = (n: number) => ({ n, title: `Page ${n}`, address: `https://a${n}.example/`, site: `a${n}.example` })
const call = (id: string, web?: object) => ({ id, tool: 'search', input: {}, risk: 'read', summary: '', state: 'done', output: '', web }) as never
const message = (...calls: never[]) => ({ steps: [{ text: '', thinking: '', calls }] })

describe('what an answer found', () => {
  it('puts several searches together and drops what came twice', () => {
    const r = (n: number) => ({ n, name: `Soup ${n}` })
    const s = shownOf(message(call('a', { sources: [source(1), source(2)], cards: [{ kind: 'recipes', recipes: [r(1), r(2)] }], note: 'Resting.' }), call('b', { sources: [source(2), source(3)], cards: [{ kind: 'recipes', recipes: [r(2), r(3)] }, { kind: 'links', links: [3] }], note: 'Resting.' })))!
    expect(s.recipes.map((x) => [x.n, x.source?.site])).toEqual([[1, 'a1.example'], [2, 'a2.example'], [3, 'a3.example']]); expect(s.links).toEqual([3]); expect(s.notes).toEqual(['Resting.'])
  })
  it('shows the first results of a call that still runs, and its last word after that', () => {
    const early = { a: { sources: [source(7)], cards: [] } }
    expect(shownOf(message(call('a')), early)!.sources.map((s) => s.n)).toEqual([7]); expect(shownOf(message(call('a', { sources: [source(8)], cards: [] })), early)!.sources.map((s) => s.n)).toEqual([8])
    expect(shownOf(message(call('x')), early)).toBeNull(); expect(shownOf({})).toBeNull()
  })
  it('knows the pages of earlier answers too', () => { expect([...sourcesOf([message(call('a', { sources: [source(1)], cards: [] })), message(call('b', { sources: [source(2)], cards: [] }))]).keys()]).toEqual([1, 2]) })
})

describe('numbers in the text', () => {
  const text = (value: string) => ({ type: 'text', value }), cite = (n: number) => ({ type: 'link', url: `#cite-${n}`, children: [text(String(n))] })
  const run = (...children: object[]): unknown => { const tree = { type: 'root', children: [{ type: 'paragraph', children }] }; citeNumbers()(tree as never); return tree.children[0]!.children }
  it('become links, one by one, and the words around them stay', () => {
    expect(run(text('It is open [1], and free [2][3].'))).toEqual([text('It is open'), cite(1), text(', and free'), cite(2), cite(3), text('.')])
    expect(run(text('Both say so [4, 5]'))).toEqual([text('Both say so'), cite(4), cite(5)])
  })
  it('leave code, real links and other brackets alone', () => {
    const code = { type: 'inlineCode', value: 'a[1]' }, link = { type: 'link', url: 'https://x.example', children: [text('see [1]')] }
    expect(run(code, link, text('a list [x] and [12345]'))).toEqual([code, link, text('a list [x] and [12345]')])
  })
  it('mean the page the app read, also when the model wrote an address for it', () => { expect(run({ type: 'linkReference', label: '1', children: [text('1')] })).toEqual([cite(1)]) })
  it('are found in the order of the text', () => { expect(citedIn('a [3], b [1][3] and [2, 7], not [4](https://x)')).toEqual([3, 1, 2, 7]) })
})

describe('the map', () => {
  const paris = { lat: 48.8584, lon: 2.2945, zoom: 16 }
  it('finds the right square', () => { const p = dots(paris); expect([Math.floor(p.x / 256), Math.floor(p.y / 256)]).toEqual([33185, 22545]) })
  it('comes back to the same place after moving there and back, also over the edge of the world', () => {
    const b = moved(moved(paris, 900, -400), -900, 400); expect(b.lat).toBeCloseTo(paris.lat, 6); expect(b.lon).toBeCloseTo(paris.lon, 6)
    expect(moved({ lat: 0, lon: 179.9, zoom: 3 }, 40, 0).lon).toBeLessThan(-160)
  })
  it('fills the whole window with squares, without a hole', () => {
    const all = squaresIn(paris, 520, 300); expect(Math.min(...all.map((t) => t.left))).toBeLessThanOrEqual(0); expect(Math.max(...all.map((t) => t.left + 256))).toBeGreaterThanOrEqual(520); expect(Math.min(...all.map((t) => t.top))).toBeLessThanOrEqual(0); expect(Math.max(...all.map((t) => t.top + 256))).toBeGreaterThanOrEqual(300)
    expect(squaresIn({ lat: 80, lon: 179, zoom: 2 }, 900, 500).every((t) => t.x >= 0 && t.x < 4 && t.y >= 0 && t.y < 4)).toBe(true)
  })
  it('shows several places at once', () => {
    const v = around([{ lat: 48.85, lon: 2.29, zoom: 17 }, { lat: 48.88, lon: 2.34, zoom: 17 }], 520, 300), a = dots({ lat: 48.85, lon: 2.29, zoom: v.zoom }), c = dots(v)
    expect(Math.abs(a.x - c.x)).toBeLessThan(215); expect(Math.abs(a.y - c.y)).toBeLessThan(100); expect(v.zoom).toBeGreaterThan(10); expect(around([paris], 520, 300)).toEqual(paris)
  })
})
it('says how long it takes', () => { expect([minutesText(35), minutesText(80), minutesText(120), minutesText(140)]).toEqual(['35 minutes', '80 minutes', '2 h', '2 h 20 min']) })
