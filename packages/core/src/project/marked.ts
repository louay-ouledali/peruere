/** Puts the number of its line on every element of a page or a drawing, so a click on it leads back to the text. Everything else stays letter for letter. */
export function marked(html: string): string {
  const out: string[] = []
  let at = 0, line = 1, counted = 0
  const lineAt = (i: number): number => { for (let n = html.indexOf('\n', counted); n >= 0 && n < i; n = html.indexOf('\n', n + 1)) { line++; counted = n + 1 } return line }
  while (at < html.length) {
    const open = html.indexOf('<', at)
    if (open < 0) break
    out.push(html.slice(at, open))
    if (html.startsWith('<!--', open)) { const end = html.indexOf('-->', open + 4), to = end < 0 ? html.length : end + 3; out.push(html.slice(open, to)); at = to; continue }
    const tag = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(open, open + 80))
    if (!tag) { out.push('<'); at = open + 1; continue }
    const from = open + tag[0].length, end = endOf(html, from)
    if (end < 0) { at = open; break }
    out.push(`${tag[0]} data-line="${lineAt(open)}"`, html.slice(from, end + 1))
    at = end + 1
    // What stands in these is no part of the page.
    if (/^(script|style|textarea|title)$/i.test(tag[1]!) && html[end - 1] !== '/') { const close = html.toLowerCase().indexOf(`</${tag[1]!.toLowerCase()}`, at), to = close < 0 ? html.length : close; out.push(html.slice(at, to)); at = to }
  }
  out.push(html.slice(at))
  return out.join('')
}
/** Where a tag ends. A sign inside quotes doesn't end it. */
function endOf(html: string, from: number): number {
  let quote = ''
  for (let i = from; i < html.length; i++) { const c = html[i]!; if (quote) { if (c === quote) quote = '' } else if (c === '"' || c === '\'') quote = c; else if (c === '>') return i }
  return -1
}
export const hasScript = (html: string): boolean => /<script\b|\son[a-z]+\s*=|javascript:/i.test(html)
