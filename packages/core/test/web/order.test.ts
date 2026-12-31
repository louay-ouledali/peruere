import { describe, expect, it } from 'vitest'
import { byDate, names, wantsNew, weak } from '../../src/web/order.ts'
import { SOURCES, type Source } from '../../src/web/services.ts'
import { merge, same } from '../../src/web/web.ts'

const [a, b] = ['you', 'brave'].map((id) => SOURCES.find((s) => s.id === id)!) as [Source, Source], NOW = Date.parse('2026-12-29T12:00:00Z')
const hit = (address: string, date?: string, title = 'T') => ({ title, address, passages: [], ...(date ? { date } : {}) })
const order = (question: string, first: ReturnType<typeof hit>[], second: ReturnType<typeof hit>[] = []): string[] => merge([{ source: a, hits: first }, { source: b, hits: second }], question, 2, NOW).map((h) => h.address)

describe('the order of the results', () => {
  it('counts a page once under its several addresses, and more for it', () => {
    for (const other of ['http://www.x.test/p', 'https://m.x.test/p/', 'https://mobile.x.test/p?utm_medium=a&msclkid=1', 'https://x.test/p?ref_src=z']) expect(same(other)).toBe(same('https://x.test/p'))
    expect(order('t', [hit('https://y.test/'), hit('https://x.test/p')], [hit('https://m.x.test/p/')])[0]).toBe('https://x.test/p')
  })
  it('takes two of one site, and all of a site the question names', () => {
    const three = ['https://github.com/a', 'https://github.com/b', 'https://github.com/c'].map((u) => hit(u))
    expect(order('a tool for tables', three)).toHaveLength(2)
    for (const q of ['tools for tables on github', 'github.com tables', 'GitHub table tool']) expect(order(q, three)).toHaveLength(3)
    expect(names('news from heise', 'heise.de')).toBe(true); expect(names('the heise of it', 'heise.de')).toBe(false); expect(names('answer on stack overflow', 'stackoverflow.com')).toBe(true); expect(names('bbc.co.uk weather', 'bbc.co.uk')).toBe(true)
  })
  it('puts the newer first and the undated below, only where the date counts', () => {
    const list = [hit('https://a.test/'), hit('https://b.test/', '2024-01-01'), hit('https://c.test/', '2026-12-20')]
    expect(order('latest version of the tool', list)).toEqual(['https://c.test/', 'https://b.test/', 'https://a.test/'])
    expect(order('how does a heat pump work', list)).toEqual(['https://a.test/', 'https://b.test/', 'https://c.test/'])
    expect(wantsNew('Preis einer Wärmepumpe')).toBe(true); expect(wantsNew('who wrote Faust')).toBe(false); expect(byDate('soon', NOW)).toBe(byDate(undefined, NOW))
  })
  it('puts pages that copy or sell below, and says why', () => {
    const bad = [['https://shop.test/x?aff=12', 'T'], ['https://couponland.test/x', 'T'], ['https://blog.test/tag/ovens/', 'T'], ['https://blog.test/ovens', 'Top 10 best ovens'], ['https://stackoom.com/q/1', 'T']] as const
    for (const [address, title] of bad) { expect(weak(address, title)).toBeTruthy(); expect(order('ovens', [hit(address, undefined, title), hit('https://good.test/')])[0]).toBe('https://good.test/') }
    expect(weak('https://docs.test/tags/how-to-use', 'How to tag')).toBeTruthy(); expect(weak('https://docs.test/guide/tags', 'Tags in the guide')).toBeNull()
  })
})
