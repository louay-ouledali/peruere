import path from 'node:path'
import { Unfit } from './kinds.ts'
import { walk } from './xml.ts'
import type { Zip } from './zip.ts'

/** A piece of a document as its author made it: a chapter, a page, a sheet or a slide. */
export interface Section { title: string; text: string }
export interface Doc { sections: Section[]; /** Pages, slides or sheets. */ pages?: number; note?: string }

/** More than this nobody reads, and no window holds. */
export const MOST_LETTERS = 5_000_000
export const cell = (s: string): string => s.replace(/\s+/g, ' ').trim().replaceAll('|', '\\|')
const row = (cells: string[]): string => `| ${cells.map(cell).join(' | ')} |`
export const table = (rows: string[][]): string => { const w = Math.max(...rows.map((r) => r.length)), full = rows.map((r) => [...r, ...Array<string>(w - r.length).fill('')]); return [row(full[0]!), `|${' --- |'.repeat(w)}`, ...full.slice(1).map(row)].join('\n') }

/** Where the parts of a file point to, by the number they use. */
function relations(zip: Zip, of: string): Map<string, { to: string; type: string }> {
  const out = new Map<string, { to: string; type: string }>(), dir = path.posix.dirname(of)
  walk(zip.text(`${dir}/_rels/${path.posix.basename(of)}.rels`) ?? '', { open: (n, a) => { if (n === 'Relationship' && a.Id && a.Target && a.TargetMode !== 'External') out.set(a.Id, { to: a.Target.startsWith('/') ? a.Target.slice(1) : path.posix.normalize(`${dir}/${a.Target}`), type: a.Type ?? '' }) } })
  return out
}

export function word(zip: Zip): Doc {
  const xml = zip.text('word/document.xml')
  if (xml === null) throw new Unfit('This is not a Word document, so give it the ending that fits and add it again.')
  const levels = new Map<string, number>()
  let style = ''
  walk(zip.text('word/styles.xml') ?? '', { open: (n, a) => {
    if (n === 'style') style = a.styleId ?? ''
    else if (n === 'name' && style) { const m = /^(?:heading (\d)|(title))$/i.exec(a.val ?? ''); if (m) levels.set(style, m[2] ? 1 : Number(m[1])) }
    else if (n === 'outlineLvl' && style && !levels.has(style) && Number(a.val) < 6) levels.set(style, Number(a.val) + 1)
  } })
  const sections: Section[] = [{ title: '', text: '' }]
  const tables: { rows: string[][] }[] = []
  let text = '', level = 0, bullet = -1, skip = 0, inText = false, letters = 0
  const add = (block: string): void => { if (letters > MOST_LETTERS) return; letters += block.length; const s = sections.at(-1)!; s.text += (s.text ? '\n' : '') + block }
  walk(xml, {
    open: (n, a) => {
      if (n === 'del' || n === 'Fallback' || n === 'moveFrom') skip++
      if (skip) return
      if (n === 'p') { if (!tables.length) { text = '' } level = 0; bullet = -1 }
      else if (n === 'pStyle') level = levels.get(a.val ?? '') ?? 0
      else if (n === 'ilvl') bullet = Math.min(8, Number(a.val) || 0)
      else if (n === 't') inText = true
      else if (n === 'tab') text += '\t'
      else if (n === 'br' || n === 'cr') text += '\n'
      else if (n === 'tbl') { tables.push({ rows: [] }); text = '' }
      else if (n === 'tr') tables.at(-1)?.rows.push([])
      else if (n === 'tc') text = ''
    },
    close: (n) => {
      if (n === 'del' || n === 'Fallback' || n === 'moveFrom') { skip = Math.max(0, skip - 1); return }
      if (skip) return
      if (n === 't') inText = false
      else if (n === 'p') {
        const t = text.trim()
        if (tables.length) { text += ' '; return }
        if (!t) return
        if (level) sections.push({ title: t.replace(/\s+/g, ' ').slice(0, 200), text: `${'#'.repeat(level)} ${t.replace(/\s+/g, ' ')}` })
        else add(bullet >= 0 ? `${'  '.repeat(bullet)}- ${t}` : `${t}\n`)
        text = ''
      } else if (n === 'tc') { tables.at(-1)?.rows.at(-1)?.push(text.trim()); text = '' }
      else if (n === 'tbl') { const t = tables.pop(), flat = t?.rows.filter((r) => r.length) ?? []; if (tables.length) text = flat.map((r) => r.join(', ')).join('; '); else { text = ''; if (flat.length) add(`${table(flat)}\n`) } }
    },
    text: (t) => { if (inText && !skip) text += t },
  })
  return { sections, ...(letters > MOST_LETTERS ? { note: 'It is so long that the end was left out.' } : {}) }
}

const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])
/** Excel counts days from the end of 1899. */
function dateOf(n: number, from1904: boolean): string {
  const d = new Date(Math.round((n + (from1904 ? 1_462 : 0) - 25_569) * 86_400) * 1_000)
  if (Number.isNaN(d.getTime())) return String(n)
  const iso = d.toISOString()
  return n < 1 ? iso.slice(11, 19) : n % 1 ? iso.slice(0, 16).replace('T', ' ') : iso.slice(0, 10)
}
export const columnName = (i: number): string => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }
const columnOf = (ref: string): number => { let n = 0; for (const c of /^[A-Z]{1,3}/.exec(ref)?.[0] ?? '') n = n * 26 + c.charCodeAt(0) - 64; return n - 1 }
export const csvCell = (s: string): string => (/[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s)

export function excel(zip: Zip): Doc {
  const book = zip.text('xl/workbook.xml')
  if (book === null) throw new Unfit('This is not an Excel file, so give it the ending that fits and add it again.')
  const to = relations(zip, 'xl/workbook.xml'), sheets: { name: string; at: string }[] = []
  let from1904 = false
  walk(book, { open: (n, a) => { if (n === 'sheet') { const at = to.get(a.id ?? '')?.to; if (at) sheets.push({ name: a.name ?? 'Sheet', at }) } else if (n === 'workbookPr') from1904 = a.date1904 === '1' || a.date1904 === 'true' } })
  const shared: string[] = []
  let one = '', on = false, sound = 0
  walk(zip.text('xl/sharedStrings.xml') ?? '', { open: (n) => { if (n === 'si') one = ''; else if (n === 't') on = true; else if (n === 'rPh') sound++ }, close: (n) => { if (n === 'si') shared.push(one); else if (n === 't') on = false; else if (n === 'rPh') sound-- }, text: (t) => { if (on && !sound) one += t } })
  const formats = new Map<number, string>(), dates: boolean[] = [], percents: boolean[] = []
  let cells = false
  walk(zip.text('xl/styles.xml') ?? '', { open: (n, a) => {
    if (n === 'numFmt') formats.set(Number(a.numFmtId), a.formatCode ?? '')
    else if (n === 'cellXfs') cells = true
    else if (n === 'xf' && cells) { const id = Number(a.numFmtId); percents.push(id === 9 || id === 10 || (formats.get(id) ?? '').includes('%')); dates.push(DATE_FORMATS.has(id) || /[ymdhs]/i.test((formats.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))) }
  }, close: (n) => { if (n === 'cellXfs') cells = false } })
  const sections: Section[] = []
  let letters = 0
  for (const s of sheets) {
    const lines: string[] = []
    let line: string[] = [], at = 0, col = 0, next = 0, type = '', styled = 0, value = '', sum = '', inValue = false, inSum = false
    walk(zip.text(s.at) ?? '', {
      open: (n, a) => {
        if (n === 'row') { line = []; at = Number(a.r) || at + 1; next = 0 }
        else if (n === 'c') { col = a.r ? columnOf(a.r) : next; type = a.t ?? ''; styled = Number(a.s) || 0; value = ''; sum = '' }
        else if (n === 'v' || n === 't') inValue = true
        else if (n === 'f') inSum = true
      },
      close: (n) => {
        if (n === 'v' || n === 't') inValue = false
        else if (n === 'f') inSum = false
        else if (n === 'c') {
          next = col + 1
          // A sum nobody has worked out yet is shown as it is written.
          const shown = value === '' && sum ? `=${sum}` : type === 's' ? shared[Number(value)] ?? '' : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : !type && value !== '' && dates[styled] ? dateOf(Number(value), from1904) : !type && percents[styled] && value !== '' ? `${Number((Number(value) * 100).toPrecision(12))}%` : value
          if (shown !== '' && col >= 0 && col < 500) { while (line.length < col) line.push(''); line[col] = shown.replace(/\s+/g, ' ') }
        } else if (n === 'row' && line.some(Boolean) && letters <= MOST_LETTERS) { const l = `${at}: ${line.map(csvCell).join(',')}`; letters += l.length; lines.push(l) }
      },
      text: (t) => { if (inValue) value += t; else if (inSum) sum += t },
    })
    sections.push({ title: `Sheet ${s.name}`, text: lines.length ? `Each line is one row, with its number first.\n${lines.join('\n')}` : '(This sheet is empty.)' })
  }
  return { sections, pages: sheets.length, ...(letters > MOST_LETTERS ? { note: 'It is so long that the end was left out.' } : {}) }
}

export function powerpoint(zip: Zip): Doc {
  const show = zip.text('ppt/presentation.xml')
  if (show === null) throw new Unfit('This is not a PowerPoint file, so give it the ending that fits and add it again.')
  const to = relations(zip, 'ppt/presentation.xml'), slides: string[] = [], sections: Section[] = []
  walk(show, { open: (n, a) => { if (n === 'sldId') { const at = to.get(a.id ?? '')?.to; if (at) slides.push(at) } } })
  const read = (at: string): { title: string; lines: string[] } => {
    let title = '', text = '', role = '', on = false, rows: string[][] | null = null
    const lines: string[] = []
    walk(zip.text(at) ?? '', {
      open: (n, a) => { if (n === 'sp') role = ''; else if (n === 'ph') role = a.type ?? 'body'; else if (n === 't') on = true; else if (n === 'p') text = rows ? text : ''; else if (n === 'br') text += ' '; else if (n === 'tbl') rows = []; else if (n === 'tr') rows?.push([]); else if (n === 'tc') text = '' },
      close: (n) => {
        if (n === 't') on = false
        else if (n === 'tc') { rows?.at(-1)?.push(text); text = '' }
        else if (n === 'tbl') { if (rows?.length) lines.push(table(rows)); rows = null; text = '' }
        else if (n === 'p') { if (rows) { text += ' '; return } const t = text.replace(/\s+/g, ' ').trim(); if (!t || /^(sldNum|dt|ftr)$/.test(role)) return; if (/^(title|ctrTitle)$/.test(role)) title += (title ? ' ' : '') + t; else lines.push(t) }
      },
      text: (t) => { if (on) text += t },
    })
    return { title, lines }
  }
  let letters = 0
  for (const [i, at] of slides.entries()) {
    if (letters > MOST_LETTERS) break
    const { title, lines } = read(at), notes = [...relations(zip, at).values()].find((r) => r.type.endsWith('/notesSlide'))
    const said = notes ? read(notes.to).lines : []
    const text = [...lines, ...(said.length ? ['Notes of the speaker:', ...said] : [])].join('\n') || '(No text on this slide.)'
    letters += text.length
    sections.push({ title: `Slide ${i + 1}${title ? `: ${title.slice(0, 160)}` : ''}`, text })
  }
  return { sections, pages: slides.length }
}
