/** Text with its look. */
export interface Run { text: string; bold?: boolean; italic?: boolean; code?: boolean; strike?: boolean; link?: string }
export type Block =
  | { is: 'heading'; level: number; runs: Run[] }
  | { is: 'words'; runs: Run[] }
  | { is: 'item'; level: number; number: number | null; runs: Run[] }
  | { is: 'quote'; runs: Run[] }
  | { is: 'code'; text: string }
  | { is: 'table'; rows: Run[][][] }
  | { is: 'picture'; name: string; alt: string }
  | { is: 'line' }

const MARKS = /(`+)(.+?)\1(?!`)|\*\*\*(?=\S)(.+?)\*\*\*|\*\*(?=\S)(.+?)\*\*|__(?=\S)(.+?)__|~~(?=\S)(.+?)~~|\*(?=[^\s*])([^*]+?)\*|(?<![\p{L}\p{N}])_(?=[^\s_])([^_]+?)_(?![\p{L}\p{N}])|\[([^\][]{1,500})\]\(\s*<?([^\s)>]{1,2000})>?(?:\s+"[^"]*")?\s*\)|\\([\\`*_{}[\]()#+.!|~-])/su
/** Links lead to web pages or mail, never to files or programs. */
const safe = (url: string): string | undefined => (/^(https?:\/\/|mailto:)[^\s"<>]+$/i.test(url) ? url : undefined)

export function runs(text: string, look: Omit<Run, 'text'> = {}, depth = 0): Run[] {
  const out: Run[] = []
  const add = (r: Run): void => { if (r.text) out.push(r) }
  let rest = text.replace(/<br\s*\/?>/gi, '\n')
  for (let m; depth < 6 && (m = MARKS.exec(rest));) {
    add({ text: rest.slice(0, m.index), ...look })
    const [all, , code, both, bold, bold2, strike, italic, italic2, label, url, plain] = m
    if (code !== undefined) add({ text: code.trim() || code, ...look, code: true })
    else if (both !== undefined) out.push(...runs(both, { ...look, bold: true, italic: true }, depth + 1))
    else if (bold ?? bold2) out.push(...runs((bold ?? bold2)!, { ...look, bold: true }, depth + 1))
    else if (strike !== undefined) out.push(...runs(strike, { ...look, strike: true }, depth + 1))
    else if (italic ?? italic2) out.push(...runs((italic ?? italic2)!, { ...look, italic: true }, depth + 1))
    else if (label !== undefined) { const link = safe(url!); out.push(...runs(label, { ...look, ...(link ? { link } : {}) }, depth + 1)) }
    else add({ text: plain!, ...look })
    rest = rest.slice(m.index + all.length)
  }
  add({ text: rest, ...look })
  return out
}
export const said = (r: Run[]): string => r.map((x) => x.text).join('')

/** The cells of a line of a table. A line inside code or after a backslash doesn't part them. */
export function cells(line: string): string[] {
  const out: string[] = []
  let code = false, now = ''
  const t = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === '|') { now += '|'; i++ }
    else if (t[i] === '|' && !code) { out.push(now.trim()); now = '' }
    else { if (t[i] === '`') code = !code; now += t[i]! }
  }
  return [...out, now.trim()]
}
const RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/

/** Markdown, the form every model writes well. What it doesn't know stays as plain words. */
export function blocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'), out: Block[] = []
  let words: string[] = [], indents: number[] = []
  const end = (): void => { if (words.length) out.push({ is: 'words', runs: runs(words.join('\n').replace(/(?<! {2}|\\)\n/g, ' ').replace(/( {2,}|\\)\n/g, '\n').trim()) }); words = [] }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    let m: RegExpExecArray | null
    // How deep an item is follows from the items before it. Models use two, three or four spaces.
    if (l.trim() && !/^\s*(?:[-*+•]|\d{1,9}[.)])\s/.test(l)) indents = []
    if (!l.trim()) { end(); continue }
    // Below an item of a list it stands further in.
    if ((m = /^( *)(`{3,}|~{3,})/.exec(l))) {
      end()
      const inside = new RegExp(`^ {0,${Math.min(m[1]!.length, 60)}}`), mark = m[2]!, body: string[] = []
      while (++i < lines.length && !lines[i]!.trim().startsWith(mark)) body.push(lines[i]!.replace(inside, ''))
      out.push({ is: 'code', text: body.join('\n') })
    } else if ((m = /^ {0,3}(#{1,6})\s+(.*?)\s*#*$/.exec(l))) { end(); out.push({ is: 'heading', level: m[1]!.length, runs: runs(m[2]!) }) }
    else if (/^ {0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { end(); out.push({ is: 'line' }) }
    else if ((m = /^\s*!\[([^\]]*)\]\(\s*<?([^)>]+?)>?\s*\)\s*$/.exec(l))) { end(); out.push({ is: 'picture', alt: m[1]!, name: m[2]!.trim() }) }
    else if (l.includes('|') && RULE.test(lines[i + 1] ?? '') && lines[i + 1]!.includes('-') && (l.trim().startsWith('|') || lines[i + 1]!.includes('|'))) {
      end()
      const rows = [cells(l)]
      for (i += 2; i < lines.length && lines[i]!.includes('|') && lines[i]!.trim(); i++) rows.push(cells(lines[i]!))
      i--
      const w = rows[0]!.length
      out.push({ is: 'table', rows: rows.map((r) => Array.from({ length: w }, (_, k) => runs(r[k] ?? ''))) })
    } else if ((m = /^(\s*)(?:[-*+•]|(\d{1,9})[.)])\s+(.*)$/.exec(l))) {
      end()
      const before = m[1]!.length
      while (indents.length && indents.at(-1)! > before) indents.pop()
      if (!indents.length || before >= indents.at(-1)! + 2) indents.push(before)
      const text = [m[3]!.replace(/^\[([ xX])\]\s+/, (_, x: string) => (x === ' ' ? '\u2610 ' : '\u2611 '))]
      while (i + 1 < lines.length && lines[i + 1]!.trim() && /^\s{2,}/.test(lines[i + 1]!) && !/^\s*([-*+•]|\d{1,9}[.)])\s/.test(lines[i + 1]!) && !/^\s*(```|~~~|\|)/.test(lines[i + 1]!)) text.push(lines[++i]!.trim())
      out.push({ is: 'item', level: Math.min(5, indents.length - 1), number: m[2] ? Number(m[2]) : null, runs: runs(text.join(' ')) })
    } else if (/^ {0,3}>/.test(l)) {
      end()
      const text = [l.replace(/^\s*>\s?/, '')]
      while (/^ {0,3}>/.test(lines[i + 1] ?? '')) text.push(lines[++i]!.replace(/^\s*>\s?/, ''))
      out.push({ is: 'quote', runs: runs(text.join('\n').trim()) })
    } else words.push(l.trimStart())
  }
  end()
  return out
}
