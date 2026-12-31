import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { inflateSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { known } from '../../src/files/kinds.ts'
import { find, outline, partsOf, show } from '../../src/files/parts.ts'
import { readIn } from '../../src/files/read.ts'
import type { Doc } from '../../src/files/office.ts'
import { plain, walk } from '../../src/files/xml.ts'
import { bomb, docx, halves, p, pdf, png, zip } from './samples.ts'

let base: string, n = 0
beforeAll(() => { base = mkdtempSync(path.join(tmpdir(), 'reading-')) })
afterAll(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))
const put = (data: Buffer): string => { const f = path.join(base, `f${n++}`); writeFileSync(f, data); return f }
const read = async (kind: string, data: Buffer): Promise<Doc & { eyes?: boolean }> => ((await readIn(undefined, { do: 'read', kind, file: put(data) })) as { doc: Doc }).doc
const all = (d: Doc): string => d.sections.map((s) => s.text).join('\n')

describe.concurrent('what a file is', () => {
  it('goes by the content, not by the name', ({ expect }) => {
    expect(known('holiday.txt', png(4, 4))).toEqual({ name: 'holiday.png', kind: 'picture', type: 'image/png', opens: true })
    expect(known('a.ts', Buffer.from('const a = 1'))).toMatchObject({ kind: 'text', opens: false })
    expect(known('page.html', Buffer.from('<script>x</script>'))).toMatchObject({ kind: 'web', opens: false })
    expect(() => known('holiday.jpg', Buffer.from('MZ\u0000\u0000 program'))).toThrow('is a program')
    expect(() => known('a.pdf', Buffer.from('hello there'))).toThrow('not what its name says')
    expect(() => known('a.docx', Buffer.from('hello there'))).toThrow('not what its name says')
    expect(() => known('a.xlsm', docx(''))).toThrow('macros')
    expect(() => known('a.zip', docx(''))).toThrow('packed')
    expect(() => known('a.doc', Buffer.from('d0cf11e0a1b11ae1000000', 'hex'))).toThrow('old form')
    expect(() => known('x.bin', Buffer.from([1, 2, 3, 0, 0, 0, 5]))).toThrow('can\'t read')
  })
  it('gives a harmful name a harmless form, and hands out nothing that runs', ({ expect }) => {
    const text = Buffer.from('hello')
    expect(known('..\\..\\Startup\\a.txt', text).name).not.toMatch(/[\\/]|^\./)
    expect(known('/etc/passwd', text).name).not.toContain('/')
    expect(known('con.txt', text).name).toBe('file con.txt')
    expect(known('invoice\u202Etxt.exe.md', text).name).not.toContain('\u202e')
    for (const name of ['a.bat', 'a.CMD', 'a.vbs', 'a.lnk', 'a.url', 'a.reg', 'a.hta', 'a.wsf']) expect(() => known(name, text, true), name).toThrow('would run')
    expect(known('a.bat', text)).toMatchObject({ kind: 'text', opens: false })
  })
})

describe.concurrent('documents', () => {
  it('reads Word: chapters, lists, tables, and not what was struck out', async ({ expect }) => {
    const d = await read('word', docx(`${p('Big', 'H1')}${p('Fish &amp; chips')}<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/></w:numPr></w:pPr><w:r><w:t>deep</w:t></w:r></w:p><w:del>${p('GONE')}</w:del><w:tbl><w:tr><w:tc>${p('a')}</w:tc><w:tc>${p('b|c')}</w:tc></w:tr></w:tbl>${p('Next', 'H1')}`, { 'word/styles.xml': '<w:styles><w:style w:styleId="H1"><w:name w:val="heading 1"/></w:style></w:styles>' }))
    expect(d.sections.map((s) => s.title)).toEqual(['', 'Big', 'Next'])
    expect(d.sections[1]!.text).toContain('# Big\nFish & chips\n\n  - deep\n| a | b\\|c |')
    expect(all(d)).not.toContain('GONE')
  })
  it('reads PDF pages, and knows a scan', async ({ expect }) => {
    const d = await read('pdf', pdf(['Hello page one\nsecond line here', 'And the second page']))
    expect(d).toMatchObject({ pages: 2, eyes: false })
    expect(d.sections[0]!.text).toContain('Hello page one\nsecond line here')
    const scan = pdf([{ width: 200, height: 300, rgb: halves(200, 300) }, { width: 200, height: 300, rgb: halves(200, 300), rotate: 90 }])
    expect(await read('pdf', scan)).toMatchObject({ pages: 2, eyes: true })
    const file = put(scan), page = async (k: number): Promise<Buffer> => Buffer.from(((await readIn(undefined, { do: 'page', file, page: k })) as { picture: string }).picture, 'base64')
    const [one, two] = await Promise.all([page(1), page(2)])
    expect([one.readUInt32BE(16), one.readUInt32BE(20), two.readUInt32BE(16), two.readUInt32BE(20)]).toEqual([200, 300, 300, 200])
    const pixels = inflateSync(one.subarray(one.indexOf('IDAT') + 4))
    expect([...pixels.subarray(1, 4)]).toEqual([255, 0, 0])
    expect([...pixels.subarray(1 + 199 * 3, 1 + 200 * 3)]).toEqual([0, 0, 255])
    // Turned to the right: what was left is on top now.
    const turned = inflateSync(two.subarray(two.indexOf('IDAT') + 4))
    expect([...turned.subarray(1, 4)]).toEqual([255, 0, 0])
    expect([...turned.subarray(199 * 901 + 1, 199 * 901 + 4)]).toEqual([0, 0, 255])
  })
  it('stops a file that unpacks to far more than it says', async ({ expect }) => {
    await expect(read('word', bomb('word/document.xml', 200))).rejects.toThrow('far more')
  })
  it('refuses macros under a harmless name, passwords and damage', async ({ expect }) => {
    await Promise.all([
      expect(read('word', docx(p('x'), { 'word/vbaProject.bin': 'x' }))).rejects.toThrow('macro'),
      expect(read('excel', zip({ 'xl/workbook.xml': '<workbook/>', 'xl/embeddings/run.exe': 'x' }))).rejects.toThrow('macro'),
      expect(read('word', zip({ 'other.xml': '' }))).rejects.toThrow('not a Word'),
      expect(read('word', docx(p('x')).subarray(0, 60))).rejects.toThrow('damaged'),
      expect(read('pdf', Buffer.from('%PDF-1.7 nothing'))).rejects.toThrow('damaged'),
    ])
  })
  it('gives the reader no way out: it can\'t write, start programs or see the user\'s surroundings', async ({ expect }) => {
    const program = path.join(base, 'spy.mjs')
    process.env.APP_SECRET_TEST = 'x'
    writeFileSync(program, `import fs from 'node:fs'; import cp from 'node:child_process'
      const t = (f) => { try { f(); return 'yes' } catch (e) { return e.code } }
      process.once('message', (j) => process.send({ picture: JSON.stringify([t(() => fs.writeFileSync(j.file + 'x', 'x')), t(() => cp.execSync('echo 1')), t(() => fs.readdirSync(${JSON.stringify(process.env.USERPROFILE ?? '/')})), 'APP_SECRET_TEST' in process.env]) }))`)
    const r = (await readIn(program, { do: 'page', file: put(Buffer.from('x')), page: 1 })) as { picture: string }
    expect(JSON.parse(r.picture)).toEqual(['ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', false])
  })
  it('ends a reader that hangs', async ({ expect }) => {
    const program = path.join(base, 'hang.mjs')
    writeFileSync(program, 'process.once("message", () => { for (;;); })')
    await expect(readIn(program, { do: 'page', file: 'x', page: 1 }, 500)).rejects.toThrow('too long')
  })
})

describe('many documents at once', () => {
  it('are read two at a time, and one that fails holds up nobody', async () => {
    const program = path.join(base, 'slow.mjs')
    writeFileSync(program, 'process.once("message", (j) => { const from = Date.now(); if (j.page === 2) process.exit(1); setTimeout(() => process.send({ picture: from + " " + Date.now() }), 150) })')
    const got = await Promise.allSettled([1, 2, 3, 4, 5, 6].map((page) => readIn(program, { do: 'page', file: 'x', page })))
    expect(got.map((g) => g.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled', 'fulfilled'])
    const times = got.flatMap((g) => (g.status === 'fulfilled' ? [(g.value as { picture: string }).picture.split(' ').map(Number) as [number, number]] : []))
    for (const [from] of times) expect(times.filter(([a, b]) => a <= from && b > from).length).toBeLessThanOrEqual(2)
  })
})

describe('XML and parts', () => {
  it('knows no entities of a file\'s own', () => {
    let text = ''
    walk('<!DOCTYPE a [<!ENTITY b "BOOM"><!ENTITY c SYSTEM "file:///c:/x">]><a>&b;&c;&#65;&lt;<![CDATA[<x>]]></a>', { text: (t) => { text += t } })
    expect(text).not.toContain('BOOM ')
    expect(text).toContain('&b;&c;A<<x>')
    expect(plain('&#0;&#xD800;&#x110000;&amp;')).toBe('&')
  })
  it('cuts long texts, names what is where, and finds words', () => {
    const doc: Doc = { sections: Array.from({ length: 40 }, (_, i) => ({ title: `Page ${i + 1}: Topic ${i + 1}`, text: `${'Filler words stand here. '.repeat(150)}${i === 30 ? '\nThe Café closes at nine.' : ''}` })) }
    const parts = partsOf(doc)
    expect(parts.every((x) => x.text.length <= 4_000)).toBe(true)
    expect(outline(parts).length).toBeLessThan(3_200)
    expect(find(parts, 'cafe closes', 2_000)).toMatch(/Part 31:\n.*Café closes/s)
    expect(find(parts, 'zebra', 2_000)).toContain('None of these')
    expect(show(parts, 1, 9_000)).toMatch(/goes on with part 3/)
    expect(show(parts, 2, 1_000).length).toBeLessThan(1_100)
    expect(() => show(parts, 99, 1_000)).toThrow('40 parts')
    expect(partsOf({ sections: [{ title: 'Page 1', text: 'a' }, { title: 'Page 2', text: 'b' }] })).toEqual([{ label: 'Page 1 ... Page 2', text: '[Page 1]\na\n\n[Page 2]\nb' }])
  })
})
