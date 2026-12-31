import { createRequire } from 'node:module'
import path from 'node:path'
import { png } from '../control/png.ts'
import { NO_WORDS, Unfit } from './kinds.ts'
import { MOST_LETTERS, type Doc } from './office.ts'

interface Item { str?: string; hasEOL?: boolean; transform?: number[]; height?: number }
interface Raw { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray }
interface PdfPage {
  rotate: number
  getTextContent(): Promise<{ items: Item[] }>
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>
  objs: { get(id: string, done: (v: unknown) => void): void }
  commonObjs: { get(id: string, done: (v: unknown) => void): void }
  cleanup(): void
}
interface Pdf { numPages: number; getPage(n: number): Promise<PdfPage> }

const MOST_PAGES = 3_000

async function open(data: Buffer): Promise<{ pdf: Pdf; ops: Record<string, number> }> {
  // pdf.js reaches for a drawing library that this app leaves out. Reading words and pictures works without it, so its warnings say nothing.
  const { warn } = console
  console.warn = () => {}
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  // The part that reads the file runs right here: this process is there for one file only.
  ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string)
  console.warn = warn
  const home = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), at = (f: string): string => (process.platform === 'win32' ? `${path.join(home, f).replaceAll('\\', '/')}/` : `${path.join(home, f)}/`)
  try {
    const pdf = await lib.getDocument({ data: new Uint8Array(data), isEvalSupported: false, enableXfa: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, verbosity: 0, cMapUrl: at('cmaps'), cMapPacked: true, standardFontDataUrl: at('standard_fonts'), wasmUrl: at('wasm'), iccUrl: at('iccs') } as never).promise
    return { pdf: pdf as unknown as Pdf, ops: lib.OPS as unknown as Record<string, number> }
  } catch (e) {
    if ((e as Error).name === 'PasswordException') throw new Unfit('This PDF is locked with a password. Save it without one first.')
    throw new Unfit('This PDF is damaged, so get it again or save it anew.')
  }
}

/** The words of a page in lines, with an empty line where the page has room between them. The line in the largest letters is its title. */
function wordsOf(items: Item[]): { text: string; title: string } {
  let text = '', line = '', tall = 0, size = 0, last: number | null = null
  const big = { size: 0, text: '' }, sizes: number[] = []
  const end = (): void => {
    const l = line.replace(/[ \t]+/g, ' ').trim()
    if (l) { text += `${l}\n`; sizes.push(size); if (size > big.size * 1.05) { big.size = size; big.text = l } }
    line = ''; size = 0
  }
  for (const i of items) {
    if (i.str === undefined) continue
    const y = i.transform?.[5] ?? 0, h = i.height || tall
    if (i.str.trim()) {
      if (last !== null && Math.abs(last - y) > h * 0.6 && line.trim()) end()
      if (last !== null && h && last - y > h * 1.9 && text && !text.endsWith('\n\n')) text += '\n'
      last = y; tall = h; size = Math.max(size, h)
    }
    line += i.str
    if (i.hasEOL) end()
  }
  end()
  const usual = sizes.sort((a, b) => a - b)[Math.floor(sizes.length / 2)] ?? 0
  return { text: text.trim(), title: big.size > usual * 1.15 && big.text.length <= 140 ? big.text : '' }
}

export async function readPdf(data: Buffer): Promise<Doc & { eyes: boolean }> {
  const { pdf } = await open(data)
  const sections: Doc['sections'] = [], bare: number[] = []
  let letters = 0, lost = 0
  if (!pdf.numPages) throw new Unfit('This PDF has no pages, so save it again from the program that made it.')
  for (let n = 1; n <= Math.min(pdf.numPages, MOST_PAGES) && letters <= MOST_LETTERS; n++) {
    try {
      const page = await pdf.getPage(n), { text, title } = wordsOf((await page.getTextContent()).items)
      page.cleanup()
      if (text.replace(/\s/g, '').length < 12) bare.push(n)
      letters += text.length
      sections.push({ title: `Page ${n}${title ? `: ${title}` : ''}`, text: text || NO_WORDS })
    } catch { lost++; sections.push({ title: `Page ${n}`, text: '(This page is damaged.)' }) }
  }
  const eyes = bare.length > sections.length * 0.8
  const note = [sections.length < pdf.numPages && `Only the first ${sections.length} of ${pdf.numPages} pages were read.`, lost && `${lost} ${lost === 1 ? 'page is' : 'pages are'} damaged.`, !eyes && bare.length && `${bare.length === 1 ? 'Page' : 'Pages'} ${bare.slice(0, 10).join(', ')}${bare.length > 10 ? ' and more' : ''} ${bare.length === 1 ? 'has' : 'have'} no text.`].filter(Boolean).join(' ')
  return { sections, pages: pdf.numPages, eyes, ...(note ? { note } : {}) }
}

/** The picture a scanned page is made of. A scan is one large picture per page, or some strips below each other, so the app takes them out instead of drawing the page. */
export async function pageOf(data: Buffer, n: number): Promise<Buffer | null> {
  const { pdf, ops } = await open(data)
  if (n < 1 || n > pdf.numPages) return null
  const page = await pdf.getPage(n), list = await page.getOperatorList(), found: Raw[] = []
  const seen = new Set<string>()
  for (const [i, fn] of list.fnArray.entries()) {
    const arg = list.argsArray[i]?.[0]
    let raw: Raw | null = null
    if (fn === ops.paintInlineImageXObject) raw = arg as Raw
    else if (fn === ops.paintImageXObject && typeof arg === 'string' && !seen.has(arg)) { seen.add(arg); raw = await new Promise<Raw | null>((done) => { setTimeout(() => done(null), 20_000).unref(); (arg.startsWith('g_') ? page.commonObjs : page.objs).get(arg, (v) => done(v as Raw | null)) }) }
    if (raw?.data && raw.width >= 50 && raw.height >= 8 && raw.width * raw.height <= 120e6) found.push(raw)
  }
  if (!found.length) return null
  const widest = Math.max(...found.map((r) => r.width)), largest = found.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a))
  const strips = found.length > 1 && largest.height < widest * 0.7 ? found.filter((r) => r.width === widest) : [largest]
  const height = strips.reduce((s, r) => s + r.height, 0)
  if (widest * height > 120e6) return null
  const all = Buffer.alloc(strips[0]!.width * height * 4)
  let at = 0
  for (const r of strips) { pixels(r).copy(all, at); at += r.width * r.height * 4 }
  const t = turned(all, strips[0]!.width, height, ((page.rotate % 360) + 360) % 360)
  return png(t.data, t.width, t.height)
}
/** Blue, green, red and one unused, the order `png` wants. */
function pixels(r: Raw): Buffer {
  const { width: w, height: h, data } = r, out = Buffer.alloc(w * h * 4), d = data!
  const kind = r.kind ?? (d.length >= w * h * 4 ? 3 : d.length >= w * h * 3 ? 2 : 1)
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    if (kind === 1) { const v = (d[y * ((w + 7) >> 3) + (x >> 3)]! >> (7 - (x & 7))) & 1 ? 255 : 0; out[o] = v; out[o + 1] = v; out[o + 2] = v }
    else { const i = (y * w + x) * (kind === 3 ? 4 : 3); out[o] = d[i + 2]!; out[o + 1] = d[i + 1]!; out[o + 2] = d[i]! }
  }
  return out
}
function turned(data: Buffer, width: number, height: number, by: number): { data: Buffer; width: number; height: number } {
  if (!by || by % 90) return { data, width, height }
  const flat = by !== 180, w = flat ? height : width, h = flat ? width : height, out = Buffer.alloc(data.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [nx, ny] = by === 90 ? [height - 1 - y, x] : by === 180 ? [width - 1 - x, height - 1 - y] : [y, width - 1 - x]
    out.writeUInt32LE(data.readUInt32LE((y * width + x) * 4), (ny * w + nx) * 4)
  }
  return { data: out, width: w, height: h }
}
