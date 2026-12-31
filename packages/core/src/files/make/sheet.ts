import { strToU8, zipSync, type Zippable } from 'fflate'
import { columnName, csvCell } from '../office.ts'
import { blocks, said, type Block } from './markdown.ts'

export interface Sheet { name: string; rows: string[][] }

/** Tables from Markdown, or lines with commas. A heading before a table names its sheet. */
export function sheetsOf(content: string): Sheet[] {
  const all = blocks(content), tables = all.filter((b) => b.is === 'table')
  if (tables.length) {
    const out: Sheet[] = []
    let name = ''
    for (const b of all) {
      if (b.is === 'heading') name = said(b.runs)
      else if (b.is === 'table') { out.push({ name: name || `Sheet ${out.length + 1}`, rows: (b as Block & { is: 'table' }).rows.map((r) => r.map(said)) }); name = '' }
    }
    return out
  }
  const code = all.find((b) => b.is === 'code'), text = code && all.length <= 2 ? code.text : content, out: Sheet[] = []
  // "# Name" in front of lines with commas begins a sheet.
  for (const piece of text.replace(/\r\n?/g, '\n').split(/^(?=#{1,6}\s)/m)) {
    const m = /^#{1,6}\s+(.*)\n?/.exec(piece), rows = lines((m ? piece.slice(m[0].length) : piece).trim())
    if (rows.length) out.push({ name: m?.[1]?.trim() || `Sheet ${out.length + 1}`, rows })
  }
  return out
}
/** Lines with commas, semicolons or tabs between the cells. */
export function lines(text: string): string[][] {
  if (!text) return []
  const first = text.split('\n', 1)[0]!, by = [',', ';', '\t'].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a))
  const out: string[][] = [[]]
  let cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false; else cell += c }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = '' }
    else if (c === by) { out.at(-1)!.push(cell.trim()); cell = '' }
    else if (c === '\n') { out.at(-1)!.push(cell.trim()); cell = ''; out.push([]) }
    else cell += c
  }
  out.at(-1)!.push(cell.trim())
  return out.filter((r) => r.some(Boolean))
}

const NUMBER = /^[-+]?(\d{1,15}|\d{1,3}(,\d{3})+)(\.\d+)?$/
/** A number as a program reads it. Long ones and those that begin with a zero are names, such as a phone number. */
function numberOf(s: string): { value: number; look: number } | null {
  const percent = s.endsWith('%'), t = percent ? s.slice(0, -1).trim() : s
  if (!NUMBER.test(t) || /^[-+]?0\d/.test(t) || t.startsWith('+')) return null
  const value = Number(t.replaceAll(',', '')), parts = (/\.(\d+)$/.exec(t)?.[1] ?? '').length
  return percent ? { value: value / 100, look: parts ? 5 : 4 } : { value, look: t.includes(',') ? (parts ? 3 : 2) : 0 }
}
const FUNCTIONS = new Set('SUM AVERAGE MIN MAX COUNT COUNTA COUNTIF SUMIF SUMPRODUCT ROUND ROUNDUP ROUNDDOWN ABS IF AND OR NOT MEDIAN STDEV INT MOD POWER SQRT RANK LARGE SMALL IFERROR'.split(' '))
/** Sums and the like, within this file. Everything that reaches out, to other files, programs or the web, stays plain words. */
export function formula(s: string): string | null {
  if (!s.startsWith('=') || s.length > 500 || /[!|[\]{}@#\\]/.test(s.replace(/"[^"]*"/g, ''))) return null
  const bare = s.slice(1).replace(/"[^"]*"/g, '1').replaceAll('$', '').replace(/\b[A-Z]{1,3}:[A-Z]{1,3}\b/gi, '1')
  if (!/^[\w\s:.,;+\-*/^()<>=&%]+$/.test(bare)) return null
  for (const [, name, call] of bare.matchAll(/([A-Za-z_][\w.]*)\s*(\()?/g)) if (call ? !FUNCTIONS.has(name!.toUpperCase()) : !/^([A-Za-z]{1,3}\d{1,7}|TRUE|FALSE)$/i.test(name!)) return null
  return s.slice(1)
}

const x = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

export function excelOf(sheets: Sheet[]): Buffer {
  const names: string[] = []
  for (const s of sheets) {
    const base = s.name.replace(/[[\]:*?/\\\u0000-\u001f]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 28) || 'Sheet'
    let name = base
    for (let i = 2; names.some((n) => n.toLowerCase() === name.toLowerCase()); i++) name = `${base} ${i}`
    names.push(name)
  }
  const files: Zippable = {}
  const put = (name: string, text: string): void => { files[name] = strToU8(HEAD + text) }
  put('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`)
  put('_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  put('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="0" fullCalcOnLoad="1"/></workbook>`)
  put('xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`)
  // Looks: 0 plain, 1 heading, then #,##0 and #,##0.00 and percent without and with decimals.
  put('xl/styles.xml', `<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F3F3"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF333333"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>${[3, 4, 9, 10].map((n) => `<xf numFmtId="${n}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')}</cellXfs></styleSheet>`)
  for (const [i, s] of sheets.entries()) {
    const w = Math.max(...s.rows.map((r) => r.length))
    const widths = Array.from({ length: w }, (_, k) => Math.min(60, Math.max(9, ...s.rows.slice(0, 1_000).map((r) => (r[k]?.startsWith('=') ? 12 : r[k]?.length ?? 0) + 2))))
    const rows = s.rows.map((r, y) => `<row r="${y + 1}">${r.map((v, k) => {
      const at = `${columnName(k)}${y + 1}`, head = y === 0 && s.rows.length > 1
      if (!v) return ''
      const n = head ? null : numberOf(v), f = head ? null : formula(v)
      return n ? `<c r="${at}"${n.look ? ` s="${n.look}"` : ''}><v>${n.value}</v></c>` : f ? `<c r="${at}"><f>${x(f)}</f></c>` : `<c r="${at}"${head ? ' s="1"' : ''} t="inlineStr"><is><t xml:space="preserve">${x(v.slice(0, 32_000))}</t></is></c>`
    }).join('')}</row>`).join('')
    put(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0">${s.rows.length > 1 ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${widths.map((c, k) => `<col min="${k + 1}" max="${k + 1}" width="${c}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData></worksheet>`)
  }
  return Buffer.from(zipSync(files, { level: 6 }))
}
/** In a CSV file every program guesses. Words that look like a formula get a mark in front, so none of them run. */
export function csvOf({ rows }: Sheet): Buffer {
  const cell = (s: string): string => csvCell(/^[=+\-@\t]/.test(s) && !numberOf(s) && !/^[-+][\d.,]+%?$/.test(s) ? `'${s}` : s)
  // The three bytes at the start tell Excel that it is UTF-8.
  return Buffer.from(`\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`)
}
