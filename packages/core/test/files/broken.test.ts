import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { known } from '../../src/files/kinds.ts'
import { readIn } from '../../src/files/read.ts'
import { bomb, docx, p, pdf, png, zip } from './samples.ts'

let base: string, n = 0
beforeAll(() => { base = mkdtempSync(path.join(tmpdir(), 'broken-')) })
afterAll(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))
const half = (b: Buffer): Buffer => b.subarray(0, Math.floor(b.length / 2))
const sheet = (rows: string): Buffer => zip({ '[Content_Types].xml': '<Types/>', 'xl/workbook.xml': '<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${rows}</sheetData></worksheet>` })
const huge = (): Buffer => { const b = Buffer.from(png(4, 4)); b.writeUInt32BE(30_000, 16); b.writeUInt32BE(30_000, 20); return b }
const CASES: [string, Buffer][] = [
  ['a.docx', Buffer.alloc(0)], ['half.docx', half(docx(p('hello world '.repeat(200))))], ['half.xlsx', half(sheet('<row><c><v>1</v></c></row>'))], ['half.pptx', half(zip({ 'ppt/presentation.xml': '<p:presentation/>' }))],
  ['half.pdf', half(pdf(['one', 'two']))], ['half.png', half(png(64, 64))], ['bare.docx', zip({ 'other.txt': 'x' })], ['bare.xlsx', zip({ '[Content_Types].xml': '<Types/>' })], ['bare.pptx', zip({ '[Content_Types].xml': '<Types/>' })],
  ['wrong.pdf', docx(p('x'))], ['wrong.docx', pdf(['x'])], ['wrong.txt', sheet('')], ['noise.pdf', Buffer.from('%PDF-1.7\n\u0000\u0001garbage')], ['nopages.pdf', pdf([])], ['blank.docx', docx('')], ['blank.xlsx', sheet('')],
  ['locked.docx', Buffer.from('d0cf11e0a1b11ae1000000000000000000000000', 'hex')], ['locked.pdf', Buffer.from(pdf(['secret']).toString('latin1').replace('/Root', '/Encrypt<</Filter/Standard/V 1/R 2/O(00000000000000000000000000000000)/U(00000000000000000000000000000000)/P -4>>/ID[(0123456789abcdef)(0123456789abcdef)]/Root'), 'latin1')],
  ['rows.csv', Buffer.from('a,b,c\n'.repeat(1_000_000))], ['rows.xlsx', sheet('<row><c><v>1</v></c></row>'.repeat(1_000_000))], ['grows.docx', bomb('word/document.xml', 450)], ['vast.png', huge()],
  ['mail.eml', Buffer.from('Subject: =?utf-8?B?!!!\nContent-Type: multipart/mixed; boundary="x"\n\n--x\n')], ['book.ipynb', Buffer.from('{"cells": [{"cell_type": "code", "source": ')], ['code.ts', Buffer.from('const a = `unclosed')],
  ['né \u202egnp.exe<>:"|?*.txt', Buffer.from('words')], [`${'long '.repeat(80)}.txt`, Buffer.from('words')], ['CON.txt', Buffer.from('words')], ['tiny.jpg', Buffer.from('ffd8ff', 'hex')],
]

/** These are not to be taken. The others are read, with what is left out said beside them. */
const BROKEN = /^(a\.docx|half|bare|wrong\.(pdf|txt)|noise|nopages|locked|grows|vast|tiny)/

it('says of every broken file what is wrong, soon, and the app stays', async () => {
  for (const [name, data] of CASES) {
    const from = Date.now()
    let said: string
    try {
      const is = known(name, data)
      if (is.kind === 'picture' || is.kind === 'sound') said = `takes it as ${is.kind} ${is.name}`
      else {
        const file = path.join(base, `f${n++}`); writeFileSync(file, data)
        const r = (await readIn(undefined, { do: 'read', kind: is.kind, file })) as { doc: { sections: { text: string }[]; note?: string; pages?: number } }
        said = `reads ${is.kind} ${is.name.slice(0, 30)}: ${r.doc.sections.reduce((k, s) => k + s.text.length, 0)} letters, pages ${r.doc.pages ?? '-'}, note ${r.doc.note ?? '-'}`
      }
    } catch (e) { said = `REFUSED ${(e as Error).name}: ${(e as Error).message}` }
    const took = Date.now() - from
    expect(took, name).toBeLessThan(10_000)
    if (BROKEN.test(name)) expect(said, name).toMatch(/^REFUSED Unfit: [^\n]+(so [^\n]+|Save it without one first|Unpack it[^\n]+|is empty)\.$/)
    else expect(said, name).not.toContain('REFUSED')
  }
}, 200_000)
