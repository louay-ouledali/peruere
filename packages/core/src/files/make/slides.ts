import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import pptxgen from 'pptxgenjs'
import type { Inlays } from './html.ts'
import { said, type Block, type Run } from './markdown.ts'

/** Small models number their slides in the title. The slide has its number already. */
const plainTitle = (t: Run[]): Run[] => t.map((r, i) => (i ? r : { ...r, text: r.text.replace(/^\s*slide\s+\d+\s*[:.)\u2013-]\s*(?=\S)/i, '') }))
interface Slide { title: Run[]; big: boolean; body: Block[]; notes: string }
/** A new slide begins at each large heading and at each line. */
export function slidesOf(all: Block[]): Slide[] {
  const out: Slide[] = []
  const top = Math.min(...all.map((b) => (b.is === 'heading' ? b.level : 9)), 9)
  // One # for the whole and ## for the slides is common, and so is # for every slide.
  const begins = all.filter((b) => b.is === 'heading' && b.level === top).length > 1 ? top : top + 1
  let now: Slide | null = null
  const fresh = (raw: Run[] = []): Slide => { const title = plainTitle(raw); now = { title, big: false, body: [], notes: '' }; out.push(now); return now }
  for (const b of all) {
    if (b.is === 'line') { now = null; continue }
    if (b.is === 'heading' && b.level <= begins) { const n = now as Slide | null; if (n && !n.title.length && !n.body.length) n.title = plainTitle(b.runs); else fresh(b.runs); continue }
    const s: Slide = now ?? fresh()
    const note = b.is === 'words' ? /^(?:speaker )?notes?:\s*/i.exec(said(b.runs)) : null
    if (note) s.notes += `${said((b as { runs: Run[] }).runs).slice(note[0].length)}\n`
    else s.body.push(b)
  }
  if (out[0]) out[0].big = out.length > 1 && out[0].body.every((b) => b.is === 'words' || (b.is === 'heading')) && out[0].body.length <= 3
  return out
}

const INK = '1A1A1A', SOFT = '666666', FONT = 'Segoe UI'
const lettersOf = (b: Block): number => ('runs' in b ? said(b.runs).length : b.is === 'code' ? b.text.length : 0)
/** Lines a block takes at this size, in a box `wide` inches wide. */
const linesOf = (b: Block, size: number, wide: number): number => (b.is === 'code' ? b.text.split('\n').length : 'runs' in b ? said(b.runs).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil((l.length * size * 0.5) / 72 / (wide - (b.is === 'item' ? 0.4 * (b.level + 1) : 0)))), 0) : 0)

/** Node and the build see this package in two ways: as the class, or as a module that holds it. */
type Class = typeof pptxgen extends { default: infer D } ? D : typeof pptxgen
const Deck = ((pptxgen as unknown as { default?: Class }).default ?? pptxgen) as Class

export async function powerpointOf(title: string, all: Block[], inlays: Inlays): Promise<Buffer> {
  const p = new Deck()
  p.layout = 'LAYOUT_WIDE'
  p.title = title; p.author = ''; p.company = ''
  p.theme = { headFontFace: FONT, bodyFontFace: FONT }
  const name = { type: 'title' as const, fontFace: FONT, bold: true, color: '000000', align: 'left' as const, margin: 0 }, number = { x: 12, y: 6.95, w: 0.8, h: 0.35, fontSize: 11, color: SOFT, fontFace: FONT }
  p.defineSlideMaster({ title: 'First', background: { color: 'FFFFFF' }, objects: [{ placeholder: { options: { ...name, name: 'title', x: 0.9, y: 2.2, w: 11.5, h: 1.6, fontSize: 40, valign: 'bottom' }, text: '' } }] })
  p.defineSlideMaster({ title: 'Page', background: { color: 'FFFFFF' }, slideNumber: number, objects: [{ placeholder: { options: { ...name, name: 'title', x: 0.8, y: 0.4, w: 11.7, h: 0.95, fontSize: 28, valign: 'middle' }, text: '' } }] })
  // The mark of a list belongs to the first piece of a line only.
  const text = (r: Run[], more: object, first: object, last: object): object[] => r.map((x, i) => ({ text: x.text, options: { ...more, ...(i === 0 ? first : {}), ...(x.bold ? { bold: true } : {}), ...(x.italic ? { italic: true } : {}), ...(x.strike ? { strike: true } : {}), ...(x.code ? { fontFace: 'Consolas' } : {}), ...(x.link ? { hyperlink: { url: x.link } } : {}), ...(i === r.length - 1 ? last : {}) } }))
  let page = 0
  for (const s of slidesOf(all)) {
    if (s.big) {
      const slide = p.addSlide({ masterName: 'First' }), t = said(s.title) || title
      page++
      slide.addText(t, { placeholder: 'title', fontSize: t.length > 70 ? 28 : 40 })
      if (s.body.length) slide.addText(s.body.map((b) => ('runs' in b ? said(b.runs) : '')).join('\n'), { x: 0.9, y: 3.95, w: 11.5, h: 1.6, fontSize: 20, color: SOFT, fontFace: FONT, valign: 'top', margin: 0 })
      if (s.notes) slide.addNotes(s.notes.trim())
      continue
    }
    const pictures = s.body.filter((b) => b.is === 'picture').map((b) => ({ b, p: inlays(b.name) })).filter((x) => x.p), tables = s.body.filter((b) => b.is === 'table'), words = s.body.filter((b) => b.is !== 'picture' && b.is !== 'table' && b.is !== 'line' && lettersOf(b) > 0)
    const beside = pictures.length > 0 && words.length > 0, wide = beside ? 5.7 : 11.7
    // Large letters when there is little to say, smaller ones for more. What still doesn't fit goes on on another slide.
    const tall = tables.length && words.length ? 2 : 5.1, high = (size: number, list: Block[]): number => list.reduce((n, b) => n + linesOf(b, size, wide) * size * 1.25 + size * 0.45, 0) / 72
    const size = [24, 22, 20, 18, 16, 14].find((n) => high(n, words) <= tall) ?? 14
    const packs: Block[][] = [[]]
    for (const b of words) { if (packs.at(-1)!.length && high(size, [...packs.at(-1)!, b]) > tall) packs.push([]); packs.at(-1)!.push(b) }
    for (const [i, pack] of packs.entries()) {
      const slide = p.addSlide({ masterName: 'Page' }), t = `${said(s.title) || title}${i ? ' (continued)' : ''}`
      page++
      slide.addText(t, { placeholder: 'title', fontSize: t.length > 110 ? 18 : t.length > 60 ? 22 : 28 })
      if (pack.length) slide.addText(pack.flatMap((b) => {
        if (b.is === 'code') return [{ text: b.text, options: { fontFace: 'Consolas', fontSize: Math.max(10, size - 4), breakLine: true } }]
        if (!('runs' in b)) return []
        const more = { fontSize: size, color: b.is === 'quote' ? SOFT : INK, ...(b.is === 'heading' ? { bold: true } : {}), ...(b.is === 'quote' ? { italic: true } : {}) }
        const list = b.is === 'item' ? { bullet: b.number === null ? { indent: 18 } : { type: 'number', indent: 24, ...(b.number > 1 ? { startAt: b.number } : {}) }, indentLevel: b.level } : {}
        return text(b.runs, more, { ...list, paraSpaceAfter: Math.round(size * 0.45) }, { breakLine: true })
      }) as never, { x: 0.8, y: 1.5, w: wide, h: tall, valign: 'top', fontFace: FONT, margin: 0 })
      if (i === 0) {
        for (const [k, { p: pic }] of pictures.slice(0, beside ? 1 : 2).entries()) {
          const many = beside ? 1 : Math.min(2, pictures.length), box = { x: beside ? 6.9 : 0.8 + k * 5.95, y: 1.5, w: beside ? 5.6 : many === 2 ? 5.75 : 11.7, h: 5.1 }, f = Math.min(box.w / pic!.width, box.h / pic!.height), w = pic!.width * f, h = pic!.height * f
          slide.addImage({ data: `${pic!.type};base64,${pic!.data.toString('base64')}`, x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h })
        }
        const grid = tables[0]
        if (grid) slide.addTable(grid.rows.map((r, n) => r.map((c) => ({ text: said(c), options: { bold: n === 0, color: INK, ...(n === 0 ? { fill: { color: 'F3F3F3' } } : {}), align: n > 0 && /^[\s$€£]*[-+]?[\d.,'\s]+%?$/.test(said(c)) ? 'right' as const : 'left' as const } }))), { x: 0.8, y: words.length ? 3.7 : 1.5, w: 11.7, fontSize: grid.rows.length > 10 ? 11 : grid.rows.length > 6 ? 14 : 18, fontFace: FONT, border: { type: 'solid', pt: 0.5, color: 'CCCCCC' }, autoPage: true, autoPageRepeatHeader: true, autoPageSlideStartY: 1, newSlideStartY: 1 } as never)
        if (s.notes) slide.addNotes(s.notes.trim())
      }
    }
  }
  if (!page) throw new Error('There is nothing to put on a slide.')
  return tidy((await p.write({ outputType: 'nodebuffer' })) as Buffer)
}
/** The package writes the settings of a line again before each of its pieces. The form allows them once, at the start. */
function tidy(made: Buffer): Buffer {
  const files = unzipSync(made)
  for (const [name, data] of Object.entries(files)) {
    if (!/^ppt\/slides\/slide\d+\.xml$/.test(name)) continue
    files[name] = strToU8(strFromU8(data).replace(/<a:p>.*?<\/a:p>/gs, (line) => { let n = 0; return line.replace(/<a:pPr\b[^>]*?(?:\/>|>.*?<\/a:pPr>)/gs, (all) => (n++ ? '' : all)) }))
  }
  return Buffer.from(zipSync(files, { level: 6 }))
}
