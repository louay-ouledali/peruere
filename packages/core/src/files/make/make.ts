import { sizeOf } from '../../control/files.ts'
import type { FoundBrowser } from '../../control/browser/find.ts'
import { cleanName } from '../../control/files.ts'
import { endingOf } from '../kinds.ts'
import { chartOf, type Chart } from './chart.ts'
import { pageOf, shutIn, type Inlay, type Inlays } from './html.ts'
import { blocks, said, type Block } from './markdown.ts'
import { print } from './print.ts'
import { csvOf, excelOf, sheetsOf } from './sheet.ts'

export interface Made { name: string; data: Buffer; /** It is safe to open although pages usually aren't: nothing in it can run. */ opens?: boolean; /** What the model should know. */ note?: string }
export interface Tools { browser: () => FoundBrowser | null; /** A picture of this chat, by its name. */ picture: (name: string) => { type: string; data: Buffer } | null; signal: AbortSignal }

/** Small models like to put the whole content into a block of code. */
const unwrap = (s: string): string => /^\s*(`{3,}|~{3,})[\w+-]*[ \t]*\n([\s\S]*?)\n?\1\s*$/.exec(s)?.[2] ?? s
const DOCS = /^(pdf|docx|pptx|html?)$/

/** A picture as a document of this kind can take it. null: it can't. */
export function inlayOf(end: string, p: { type: string; data: Buffer } | null): Inlay | null {
  const svg = p?.type === 'image/svg+xml', size = p && (svg ? sizeOfSvg(p.data) : sizeOf(p.data))
  return p && size && (svg ? end !== 'docx' && end !== 'pptx' : end !== 'docx' || !/webp|avif/.test(p.type)) ? { ...p, ...size } : null
}
/** The parts of a text as Word, slides, PDF or a page. */
export async function documentOf(name: string, title: string, all: Block[], inlays: Inlays, t: Pick<Tools, 'browser' | 'signal'>): Promise<Made> {
  const end = endingOf(name), data = end === 'docx' ? await (await import('./word.ts')).wordOf(title, all, inlays) : end === 'pptx' ? await (await import('./slides.ts')).powerpointOf(title, all, inlays) : end === 'pdf' ? await print(t.browser(), pageOf(title, all, inlays), { as: 'pdf' }, t.signal) : Buffer.from(pageOf(title, all, inlays))
  return { name, data, ...(end.startsWith('htm') ? { opens: true } : {}) }
}
/** Builds a file from Markdown. The name says which kind. */
export async function make(raw: string, given: string, t: Tools): Promise<Made> {
  const name = cleanName(raw), end = endingOf(name)
  if (!end) throw new Error('The name needs an ending that says what it should be, such as .pdf, .docx, .pptx, .xlsx, .csv, .md or .html.')
  if (/^(docm|xlsm|pptm|doc|xls|ppt|odt|ods|odp|rtf)$/.test(end)) throw new Error(`The app can't make .${end}. Use .docx, .xlsx or .pptx.`)
  if (/^(png|jpe?g|gif|webp)$/.test(end)) throw new Error('For a chart use make_chart, and for a drawn picture make_pictures. Without that tool no picture can be made here.')
  if (!given.trim()) throw new Error('The content is empty.')
  if (end === 'xlsx' || end === 'csv' || end === 'tsv') {
    const sheets = sheetsOf(given)
    if (!sheets.length) throw new Error('There is no table in the content. Write a Markdown table, or lines with commas between the cells.')
    if (end === 'xlsx') return { name, data: excelOf(sheets) }
    return { name, data: csvOf(sheets[0]!), ...(sheets.length > 1 ? { note: 'A .csv file holds one table, so only the first is in it. Use .xlsx for several.' } : {}) }
  }
  if (!DOCS.test(end)) return { name, data: Buffer.from(unwrap(given)) }
  const content = unwrap(given), missing = new Set<string>()
  const inlays: Inlays = (which) => { const is = inlayOf(end, t.picture(which)); if (!is) missing.add(which); return is }
  if (/^html?$/.test(end) && /^\s*(<!doctype|<html|<head|<body|<style|<div|<section|<main|<svg)/i.test(content)) return { name, data: Buffer.from(shutIn(content)), opens: true, note: 'Scripts and things from the web don\'t work in it.' }
  const all = blocks(content), first = all.find((b) => b.is === 'heading'), title = (first && said((first as { runs: { text: string }[] }).runs)) || name.slice(0, -end.length - 1)
  return { ...await documentOf(name, title, all, inlays, t), ...(missing.size ? { note: `These pictures were left out, because this chat has no .png or .jpg with that name: ${[...missing].join(', ').slice(0, 300)}.` } : {}) }
}
const sizeOfSvg = (b: Buffer): { width: number; height: number } | null => { const m = /<svg[^>]*?\bwidth="(\d+)[^>]*?\bheight="(\d+)/.exec(b.toString('utf8', 0, 2_000)); return m && { width: Number(m[1]), height: Number(m[2]) } }

export async function makeChart(raw: string, chart: Chart, t: Tools): Promise<Made> {
  let name = cleanName(raw), end = endingOf(name)
  if (end !== 'png' && end !== 'svg') { name = `${name}.png`; end = 'png' }
  const { svg, width, height } = chartOf(chart)
  if (end === 'svg') return { name, data: Buffer.from(svg) }
  return { name, data: await print(t.browser(), `<!doctype html><meta charset="utf-8"><style>html{overflow:hidden}body{margin:0}svg{display:block}</style>${svg}`, { as: 'png', width, height }, t.signal) }
}
