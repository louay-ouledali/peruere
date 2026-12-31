import { describe, expect, it } from 'vitest'
import { ABOUT_CODE, at, hit, isName, json, known, list, matter, num, pages, text, tool, web } from '../../src/web/shape.ts'
import type { Asking } from '../../src/web/services.ts'

/** A service that answers these words, and remembers that it was told to rest. */
const answering = (raw: string): { a: Asking; rested: string[] } => {
  const rested: string[] = []
  return { rested, a: { address: 'https://x.test', signal: new AbortController().signal, gate: { ask: async () => raw, rest: (why: string) => { rested.push(why) } } } as unknown as Asking }
}

describe('reading what a service answered', () => {
  it('takes only what really is what it should be', () => {
    expect(text('  <b>Caf&eacute;</b>\n  open  ')).toBe('Café open'); expect(text('<i></i>')).toBeUndefined(); expect(text(7)).toBeUndefined(); expect(text('abcdef', 3)).toBe('abc')
    expect(list([{ a: 1 }, null, 'x'])).toEqual([{ a: 1 }]); expect(list('x')).toEqual([])
    expect(at({ a: { b: [5] } }, 'a', 'b', '0')).toBe(5); expect(at(null, 'a')).toBeUndefined()
    expect(web('https://x.test/a')).toBeTruthy(); for (const bad of ['javascript:alert(1)', 'file:///c:/x', '//x.test', `https://x.test/${'a'.repeat(4_000)}`, 3]) expect(web(bad)).toBeUndefined()
    expect(num(3)).toBe(3); for (const bad of [0, -1, '3', Number.NaN]) expect(num(bad)).toBeUndefined()
    expect(known({ a: 1, b: undefined })).toEqual({ a: 1 }); expect(() => json('<html>')).toThrow('can\'t be read')
  })
  it('makes a result only with an address of the web', () => {
    expect(hit('T', 'ftp://x', [])).toEqual([])
    expect(hit(undefined, 'https://x.test', ['<p>a</p>', 3, ''], { date: 'nonsense', picture: 'data:x' })).toEqual([{ title: 'https://x.test', address: 'https://x.test', passages: ['a'] }])
  })
  it('reads the answer of a tool, also as events, and lets a service that says no rest', async () => {
    const said = JSON.stringify({ result: { content: [{ type: 'text', text: 'Found' }] } })
    for (const raw of [said, `event: message\ndata: ${said}\n`]) expect(await tool(answering(raw).a, 'search', {})).toBe('Found')
    const limit = answering(JSON.stringify({ result: { isError: true, content: [{ type: 'text', text: 'Rate limit reached' }] } }))
    await expect(tool(limit.a, 'search', {})).rejects.toThrow('said no'); expect(limit.rested).toEqual(['it was asked too quickly or too often'])
    const empty = answering('nothing'); await expect(tool(empty.a, 'search', {})).rejects.toThrow()
  })
  it('puts the pages of Wikimedia in their order, and takes its trouble as a no', () => {
    expect(pages(answering('').a, JSON.stringify({ query: { pages: [{ index: 2, title: 'B' }, { index: 1, title: 'A' }] } })).map((p) => p['title'])).toEqual(['A', 'B'])
    const busy = answering(''); expect(() => pages(busy.a, JSON.stringify({ error: { code: 'maxlag' } }))).toThrow('too busy'); expect(busy.rested).toEqual(['it has too much to do'])
  })
  it('knows what a question is about', () => {
    expect(matter('What is the latest price of the Fairphone?')).toEqual(['Fairphone']); expect(matter('latest news').length).toBeGreaterThan(0)
    expect(isName('Lyon', 'trains to Lyon')).toBe(true); expect(isName('Trains', 'Trains to Lyon')).toBe(false); expect(isName('rtx4090', 'buy rtx4090')).toBe(true)
    expect(ABOUT_CODE.test('sort a list in Python')).toBe(true); expect(ABOUT_CODE.test('a c++ error')).toBe(true); expect(ABOUT_CODE.test('pythons in the zoo')).toBe(false)
  })
})
