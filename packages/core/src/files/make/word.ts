import { AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, type ParagraphChild } from 'docx'
import type { Inlays } from './html.ts'
import type { Block, Run } from './markdown.ts'

const LEVELS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6]
/** Letters XML doesn't allow would make Word call the file damaged. */
const clean = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
function words(all: Run[], more: { italics?: boolean; bold?: boolean; color?: string } = {}): ParagraphChild[] {
  return all.flatMap((r): ParagraphChild[] => {
    const made = clean(r.text).split('\n').map((text, i) => new TextRun({ text, ...(i ? { break: 1 } : {}), ...more, ...(r.bold ? { bold: true } : {}), ...(r.italic ? { italics: true } : {}), ...(r.strike ? { strike: true } : {}), ...(r.code ? { font: 'Consolas' } : {}), ...(r.link ? { style: 'Hyperlink' } : {}) }))
    return r.link ? [new ExternalHyperlink({ link: r.link, children: made })] : made
  })
}

export async function wordOf(title: string, all: Block[], inlays: Inlays): Promise<Buffer> {
  const out: (Paragraph | Table)[] = []
  /** Every numbered list counts from its own start. */
  const lists: number[] = []
  let counting = false
  for (const b of all) {
    if (b.is !== 'item') counting = false
    if (b.is === 'heading') out.push(new Paragraph({ heading: LEVELS[b.level - 1], children: words(b.runs), keepNext: true }))
    else if (b.is === 'words') out.push(new Paragraph({ children: words(b.runs) }))
    else if (b.is === 'quote') out.push(new Paragraph({ children: words(b.runs, { italics: true, color: '555555' }), indent: { left: 480 } }))
    else if (b.is === 'line') out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CCCCCC', space: 1 } } }))
    else if (b.is === 'code') out.push(new Paragraph({ shading: { fill: 'F5F5F5' }, children: clean(b.text).split('\n').map((text, i) => new TextRun({ text, font: 'Consolas', size: 19, ...(i ? { break: 1 } : {}) })) }))
    else if (b.is === 'item') {
      if (b.number === null) out.push(new Paragraph({ children: words(b.runs), bullet: { level: b.level }, spacing: { after: 60 } }))
      else {
        if (!counting) { lists.push(b.number); counting = true }
        out.push(new Paragraph({ children: words(b.runs), numbering: { reference: `n${lists.length - 1}`, level: b.level }, spacing: { after: 60 } }))
      }
    } else if (b.is === 'picture') {
      const p = inlays(b.name), kind = p && ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp' } as const)[p.type as 'image/png']
      if (p && kind) { const s = Math.min(1, 600 / p.width, 720 / p.height); out.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: kind, data: p.data, transformation: { width: Math.round(p.width * s), height: Math.round(p.height * s) }, altText: { name: clean(b.alt || b.name), title: clean(b.alt || b.name), description: clean(b.alt || b.name) } })] })) }
      if (b.alt || !p || !kind) out.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: clean(b.alt || b.name), color: '666666', size: 19 })] }))
    } else {
      const line = { style: BorderStyle.SINGLE, size: 4, color: 'CCCCCC' }, none = { style: BorderStyle.NONE, size: 0, color: 'auto' }, share = Math.floor(9_000 / b.rows[0]!.length)
      out.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: b.rows[0]!.map(() => share), borders: { top: none, left: none, right: none, insideVertical: none, bottom: line, insideHorizontal: line },
        rows: b.rows.map((r, i) => new TableRow({ tableHeader: i === 0, cantSplit: true, children: r.map((c) => new TableCell({ width: { size: share, type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 90, right: 90 }, ...(i === 0 ? { shading: { fill: 'F3F3F3' } } : {}), children: [new Paragraph({ spacing: { after: 0 }, children: words(c, i === 0 ? { bold: true } : {}) })] })) })),
      }), new Paragraph({ spacing: { after: 60 } }))
    }
  }
  const heading = (size: number, before: number): object => ({ run: { font: 'Segoe UI', size, bold: true, color: '000000' }, paragraph: { spacing: { before, after: 110 } } })
  const doc = new Document({
    title: clean(title), creator: '', lastModifiedBy: '',
    styles: { default: { document: { run: { font: 'Segoe UI', size: 22 }, paragraph: { spacing: { after: 150, line: 290 } } }, heading1: heading(42, 0), heading2: heading(30, 300), heading3: heading(25, 240), heading4: heading(22, 200), heading5: heading(22, 200), heading6: heading(22, 200) } },
    numbering: { config: lists.map((start, i) => ({ reference: `n${i}`, levels: Array.from({ length: 6 }, (_, level) => ({ level, format: level % 2 ? LevelFormat.LOWER_LETTER : LevelFormat.DECIMAL, text: `%${level + 1}.`, start: level ? 1 : start, style: { paragraph: { indent: { left: 480 * (level + 1), hanging: 320 } } } })) })) },
    sections: [{ properties: { page: { size: { width: 11_906, height: 16_838 }, margin: { top: 1_250, bottom: 1_250, left: 1_300, right: 1_300 } } }, children: out }],
  })
  return Packer.toBuffer(doc)
}
