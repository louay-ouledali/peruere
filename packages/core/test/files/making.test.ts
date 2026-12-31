import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findBrowsers } from '../../src/control/browser/find.ts'
import { chartOf, steps } from '../../src/files/make/chart.ts'
import { bodyOf } from '../../src/files/make/html.ts'
import { make, makeChart, type Tools } from '../../src/files/make/make.ts'
import { blocks, runs } from '../../src/files/make/markdown.ts'
import { print } from '../../src/files/make/print.ts'
import { csvOf, formula, sheetsOf } from '../../src/files/make/sheet.ts'
import { slidesOf } from '../../src/files/make/slides.ts'
import { readIn } from '../../src/files/read.ts'
import type { Doc } from '../../src/files/office.ts'
import { png } from './samples.ts'

let base: string, n = 0
const browser = findBrowsers()[0] ?? null
beforeAll(() => { base = mkdtempSync(path.join(tmpdir(), 'making-')) })
afterAll(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))
const tools: Tools = { browser: () => browser, picture: (name) => (name === 'tea.png' ? { type: 'image/png', data: png(80, 40) } : null), signal: new AbortController().signal }
const again = async (kind: string, data: Buffer): Promise<Doc> => { const file = path.join(base, `m${n++}`); writeFileSync(file, data); return ((await readIn(undefined, { do: 'read', kind, file })) as { doc: Doc }).doc }
const html = (md: string): string => bodyOf(blocks(md), () => null)

const TEXT = '# Tea\n\nGood **news** for [us](https://example.org).\n\n- one\n   - two\n   - three\n- four\n\n| What | Sold |\n|---|---|\n| Green | 1,200 |\n\n![The cup](tea.png)\n![Gone](nothing.png)'

describe('Markdown', () => {
  it('knows what models write', () => {
    expect(html('- a\n   - b\n   - c\n- d')).toBe('<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul>')
    expect(html('1. a\n2. b\n\ntext')).toBe('<ol><li>a</li><li>b</li></ol><p>text</p>')
    expect(html('- a\n1. b')).toBe('<ul><li>a</li></ul><ol><li>b</li></ol>')
    expect(html('a *b* `c<d` ~~e~~ snake_case_name 2 * 3 * 4')).toBe('<p>a <em>b</em> <code>c&#60;d</code> <s>e</s> snake_case_name 2 * 3 * 4</p>')
    expect(html('| a | b |\n|---|---|\n| x \\| y | 5 |\n| only |')).toContain('<td>x | y</td><td class="n">5</td></tr><tr><td>only</td>')
    expect(html('```\n# no\n```')).toBe('<pre><code># no</code></pre>')
  })
  it('lets nothing out of a text: no tags, no links to programs, no files', () => {
    expect(html('<script>x</script><img src=x onerror=y>')).not.toMatch(/<script|<img/)
    for (const to of ['javascript:alert(1)', 'file:///c:/x.exe', 'data:text/html,x', 'ms-word:ofe|u|x', 'https://a"onclick=']) expect(runs(`[a](${to})`).some((r) => r.link), to).toBe(false)
    expect(html('![x](https://evil.example/a.png)\n![x](../../secret.png)')).not.toMatch(/<img|https:/)
  })
  it('stays quick with a text made to be slow', () => {
    const began = performance.now()
    blocks(`${'*'.repeat(20_000)}\n${'['.repeat(20_000)}\n${'`'.repeat(9_999)}a\n${'| '.repeat(20_000)}\n${'_a'.repeat(10_000)}`)
    expect(performance.now() - began).toBeLessThan(3_000)
  })
})

describe('tables and charts', () => {
  it('takes tables in the forms models use', () => {
    expect(sheetsOf('## Sales\n| a | b |\n|---|---|\n| 1 | 2 |\n\n## Costs\n| c |\n|---|\n| 3 |')).toEqual([{ name: 'Sales', rows: [['a', 'b'], ['1', '2']] }, { name: 'Costs', rows: [['c'], ['3']] }])
    expect(sheetsOf('```csv\na;b\n"x; y";2\n```')).toEqual([{ name: 'Sheet 1', rows: [['a', 'b'], ['x; y', '2']] }])
  })
  it('lets sums be sums, and nothing else be a formula', () => {
    for (const ok of ['=SUM(B2:B9)', '=B2*1.19', '=IF(A1>3,"yes","no")', '=ROUND(AVERAGE($A$1:A9), 2)']) expect(formula(ok), ok).toBe(ok.slice(1))
    for (const no of ['=HYPERLINK("http://x")', '=WEBSERVICE("x")', '=cmd|\' /C calc\'!A0', '=\'C:\\[x.xlsx]S\'!A1', '=Sheet2!A1', '=INDIRECT("A1")', '=EXEC("x")', '=x', '=SUM(A1)+DDE("a")']) expect(formula(no), no).toBeNull()
    expect(csvOf({ name: '', rows: [['=1+1', '@x', '-5', '+a', '-3.2%', 'a,b']] }).toString()).toBe('\ufeff\'=1+1,\'@x,-5,\'+a,-3.2%,"a,b"\r\n')
  })
  it('draws what the numbers say', () => {
    expect(steps(0, 1_500, true)).toEqual([0, 500, 1_000, 1_500])
    expect(steps(-3, 7, true)).toEqual([-4, -2, 0, 2, 4, 6, 8])
    expect(steps(5, 5, false).length).toBeGreaterThan(2)
    const one = { kind: 'bar' as const, title: 'a <b>', labels: ['x"y'], series: [{ name: 's', values: [3] }] }
    expect(chartOf(one).svg).not.toMatch(/<b>|x"y/)
    expect(() => chartOf({ ...one, labels: ['x', 'y'] })).toThrow('has 1 values, but there are 2 labels')
    for (const kind of ['bar', 'line', 'pie'] as const) for (const values of [[0, 0], [-1, -2], [1e12, 3], [0.001, null]]) expect(chartOf({ ...one, kind, labels: ['a', 'b'], series: [{ name: 's', values }] }).svg).not.toMatch(/NaN|Infinity/)
  })
})

describe('files', () => {
  it('makes slides, one for each heading, with notes', async () => {
    const md = '# Tea\nA short talk\n\n## Where\n- **Hills** and mist\n- Japan\n\nNotes: smile\n\n## Slide 3: How\n- Water\n---\n## End\n- Thanks'
    expect(slidesOf(blocks(md)).map((s) => s.title[0]?.text)).toEqual(['Tea', 'Where', 'How', 'End'])
    const d = await again('powerpoint', (await make('talk.pptx', md, tools)).data)
    expect(d.sections.map((s) => s.title)).toEqual(['Slide 1: Tea', 'Slide 2: Where', 'Slide 3: How', 'Slide 4: End'])
    expect(d.sections[1]!.text).toBe('Hills and mist\nJapan\nNotes of the speaker:\nsmile')
    // Too much for one slide goes on on the next one.
    expect((await again('powerpoint', (await make('t.pptx', `## Long\n${'- A point with quite a few words in it, so it takes a line and more on the slide\n'.repeat(40)}`, tools)).data)).pages).toBeGreaterThan(2)
  })
  it('makes Word and Excel files that hold everything', async () => {
    const w = await make('a.docx', TEXT, tools), d = await again('word', w.data)
    expect(w.note).toContain('nothing.png')
    expect(d.sections[1]!.text).toContain('- one\n  - two\n  - three\n- four')
    expect(d.sections[1]!.text).toContain('| Green | 1,200 |')
    expect((await again('excel', (await make('a.xlsx', '| a | n |\n|---|---|\n| 007 | 12% |\n| x\u0001<&> | =SUM(A1:A2) |', tools)).data)).sections[0]!.text).toContain('1: a,n\n2: 007,12%\n3: x<&>,=SUM(A1:A2)')
  })
  it('shuts pages in, whoever wrote them', async () => {
    const own = (await make('a.html', '<html><head><script>fetch("https://x")</script></head><body>Hi</body></html>', tools)).data.toString()
    expect(own.indexOf('Content-Security-Policy')).toBeLessThan(own.indexOf('<script>'))
    expect(own).toContain('default-src \'none\'')
    await expect(make('a.exe', 'MZ', tools).then((m) => m.name)).resolves.toBe('a.exe')
    await expect(make('a.docm', 'x', tools)).rejects.toThrow('can\'t make .docm')
    await expect(make('noend', 'x', tools)).rejects.toThrow('ending')
  })
  it.skipIf(!browser)('prints PDF and PNG without scripts and without a network', async () => {
    let calls = 0
    const server = createServer((_, r) => { calls++; r.end('x') })
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r) })
    const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
    try {
      const evil = `<!doctype html><link rel=stylesheet href="${at}a.css"><img src="${at}b.png"><iframe src="${at}c"></iframe><p>before</p><script>document.body.innerHTML='SCRIPT RAN';fetch('${at}d')</script>`
      const [bad, good, chart] = await Promise.all([print(browser, evil, { as: 'pdf' }), make('a.pdf', TEXT, tools), makeChart('c', { kind: 'bar', title: 'T', labels: ['a'], series: [{ name: 's', values: [1] }] }, tools)])
      const [b, g] = await Promise.all([again('pdf', bad), again('pdf', good.data)])
      expect(b.sections[0]!.text).toContain('before')
      expect(b.sections[0]!.text).not.toContain('SCRIPT RAN')
      expect(calls).toBe(0)
      expect(g.sections[0]!.title).toBe('Page 1: Tea')
      expect(g.sections[0]!.text).toMatch(/Green 1,200/)
      expect(chart.name).toBe('c.png')
      expect(chart.data.readUInt32BE(16)).toBe(1_920)
    } finally { server.close() }
  }, 60_000)
  it('says what is missing without a browser', async () => { await expect(make('a.pdf', 'x', { ...tools, browser: () => null })).rejects.toThrow('Word file') })
})
