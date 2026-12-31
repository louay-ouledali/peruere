import type { Block, Run } from './markdown.ts'

/** A picture that goes into a document, already read from the session. */
export interface Inlay { type: string; data: Buffer; width: number; height: number }
export type Inlays = (name: string) => Inlay | null

export const escape = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const run = (r: Run): string => {
  let t = escape(r.text).replaceAll('\n', '<br>')
  if (r.code) t = `<code>${t}</code>`
  if (r.bold) t = `<strong>${t}</strong>`
  if (r.italic) t = `<em>${t}</em>`
  if (r.strike) t = `<s>${t}</s>`
  return r.link ? `<a href="${escape(r.link)}">${t}</a>` : t
}
const words = (all: Run[]): string => all.map(run).join('')
const numeric = (r: Run[]): boolean => /^[\s$€£]*[-+(]?[\d.,'\s]+[)%]?\s*[\w%€$£]{0,4}$/.test(r.map((x) => x.text).join('')) && r.length > 0

export function bodyOf(all: Block[], inlays: Inlays): string {
  let out = ''
  const open: ('ul' | 'ol')[] = []
  const lists = (depth: number): void => { while (open.length > depth) out += `</li></${open.pop()}>` }
  for (const b of all) {
    if (b.is !== 'item') lists(0)
    if (b.is === 'heading') out += `<h${b.level}>${words(b.runs)}</h${b.level}>`
    else if (b.is === 'words') out += `<p>${words(b.runs)}</p>`
    else if (b.is === 'quote') out += `<blockquote>${words(b.runs)}</blockquote>`
    else if (b.is === 'code') out += `<pre><code>${escape(b.text)}</code></pre>`
    else if (b.is === 'line') out += '<hr>'
    else if (b.is === 'picture') { const p = inlays(b.name); out += p ? `<figure><img alt="${escape(b.alt)}" src="data:${p.type};base64,${p.data.toString('base64')}">${b.alt ? `<figcaption>${escape(b.alt)}</figcaption>` : ''}</figure>` : `<p><em>${escape(b.alt || b.name)}</em></p>` }
    else if (b.is === 'table') {
      const right = b.rows[0]!.map((_, k) => b.rows.length > 1 && b.rows.slice(1).every((r) => numeric(r[k]!) || !r[k]!.length) && b.rows.slice(1).some((r) => r[k]!.length)), at = (k: number): string => (right[k] ? ' class="n"' : '')
      out += `<table><thead><tr>${b.rows[0]!.map((c, k) => `<th${at(k)}>${words(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.slice(1).map((r) => `<tr>${r.map((c, k) => `<td${at(k)}>${words(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    } else {
      const kind = b.number === null ? 'ul' : 'ol', level = Math.min(b.level, open.length)
      if (open.length > level + 1) lists(level + 1)
      if (open.length === level + 1 && open[level] !== kind) lists(level)
      if (open.length === level + 1) out += '</li>'
      else { open.push(kind); out += kind === 'ol' && b.number !== 1 ? `<ol start="${b.number}">` : `<${kind}>` }
      out += `<li>${words(b.runs)}`
    }
  }
  lists(0)
  return out
}

/** Nothing in a page the app makes can run, and nothing in it can call out. */
export const SHUT = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:; base-uri \'none\'; form-action \'none\'">'
const LOOK = `:root{color-scheme:light}*{box-sizing:border-box}body{margin:0 auto;max-width:46rem;padding:3rem 1.5rem;background:#fff;color:#1a1a1a;font:400 11pt/1.55 "Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif;overflow-wrap:break-word}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.5em 0 .5em;color:#000;font-weight:600;break-after:avoid}h1{font-size:22pt;margin-top:0}h2{font-size:15.5pt}h3{font-size:12.5pt}h4,h5,h6{font-size:11pt}
p,ul,ol,blockquote,pre,table,figure{margin:0 0 .9em}ul,ol{padding-left:1.5em}li{margin:.2em 0}li>ul,li>ol{margin:.2em 0}a{color:#1757ac}
blockquote{padding:0 0 0 1.4em;color:#555;font-style:italic}code{font:.92em Consolas,"SF Mono",Menlo,monospace;background:#f3f3f3;padding:.1em .3em;border-radius:3px}
pre{background:#f5f5f5;padding:.9em 1em;border-radius:6px;white-space:pre-wrap;font-size:9.5pt;line-height:1.45}pre code{background:none;padding:0}
table{border-collapse:collapse;width:100%;font-size:10pt}th,td{text-align:left;vertical-align:top;padding:.45em .7em;border-bottom:1px solid #ddd}th{border-bottom:1.5px solid #333;font-weight:600}.n{text-align:right;font-variant-numeric:tabular-nums}tr,figure,img{break-inside:avoid}thead{display:table-header-group}
figure{text-align:center}img{max-width:100%;max-height:19cm}figcaption{color:#666;font-size:9.5pt;margin-top:.4em}hr{border:0;border-top:1px solid #ccc;margin:1.6em 0}
@media print{body{max-width:none;padding:0}}`

export function pageOf(title: string, all: Block[], inlays: Inlays): string {
  return `<!doctype html>\n<html><head><meta charset="utf-8">${SHUT}<meta name="viewport" content="width=device-width"><title>${escape(title)}</title><style>${LOOK}</style></head><body>\n${bodyOf(all, inlays)}\n</body></html>\n`
}
/** A page the model wrote itself. The rule stands before everything in it, so its scripts don't run and it reaches nothing. */
export function shutIn(html: string): string { return `<!doctype html>\n<meta charset="utf-8">${SHUT}\n${html.replace(/^\s*<!doctype[^>]*>/i, '')}` }
