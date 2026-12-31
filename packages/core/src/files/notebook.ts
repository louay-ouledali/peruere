import { randomBytes } from 'node:crypto'
import { stripVTControlCharacters } from 'node:util'

/**
 * Notebooks of Jupyter. The model never sees their JSON: it reads the cells one below the other, each under a line with its number, and edits them in the same form.
 * Only what is different is written into the file. Everything else in it stays byte for byte, the outputs too.
 */
export const isNotebook = (name: string): boolean => /\.ipynb$/i.test(name)
/** They hold their pictures, so they may be larger than other files. */
export const LARGEST_NOTEBOOK = 50e6
/** More than this nobody writes. Then it is read as the text it is. */
const MOST_CELLS = 5_000

type Range = [from: number, to: number]
type Type = 'code' | 'markdown' | 'raw'
interface Cell { type: Type; source: string; outputs: unknown[]; /** It ran in the state it is in now. */ ran: boolean; at: Range }
interface Notebook { cells: Cell[]; language: string; text: string; /** From the bracket that opens the cells to the one that closes them. */ all: Range; ids: boolean }

/** Where the value that begins here ends. The text is JSON that was read before, so nothing in it is wrong. */
function endOf(t: string, from: number): number {
  let depth = 0
  for (let i = from; i < t.length; i++) {
    const c = t[i]!
    if (c === '"') { for (i++; t[i] !== '"'; i++) if (t[i] === '\\') i++; if (!depth) return i + 1 } else if (c === '{' || c === '[') depth++
    else if (c === '}' || c === ']') { if (!--depth) return i + 1 } else if (!depth) { while (i < t.length && !/[\s,\]}]/.test(t[i]!)) i++; return i }
  }
  return t.length
}
const past = (t: string, i: number): number => { while (/[\s,:]/.test(t[i] ?? '')) i++; return i }
function parts(t: string, [from, to]: Range): Range[] { const out: Range[] = []; for (let i = past(t, from + 1); i < to - 1;) { const end = endOf(t, i); out.push([i, end]); i = past(t, end) } return out }
/** The members of an object. A name that stands there twice counts as the last one, as everywhere. */
function members(t: string, at: Range): Map<string, Range> { const all = parts(t, at), out = new Map<string, Range>(); for (let i = 0; i + 1 < all.length; i += 2) out.set(JSON.parse(t.slice(...all[i]!)) as string, all[i + 1]!); return out }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const joined = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? v.filter((x) => typeof x === 'string').join('') : '')
/** null: this is no notebook, or one of a kind that is older than 2014. */
export function readNotebook(text: string): Notebook | null {
  let all: unknown
  try { all = JSON.parse(text) } catch { return null }
  if (!isObject(all) || !Array.isArray(all['cells']) || all['cells'].length > MOST_CELLS || !all['cells'].every(isObject)) return null
  const at = members(text, [past(text, 0), text.trimEnd().length]).get('cells')!, places = parts(text, at), meta = isObject(all['metadata']) ? all['metadata'] : {}, info = isObject(meta['language_info']) ? meta['language_info']['name'] : undefined, kernel = isObject(meta['kernelspec']) ? meta['kernelspec']['language'] : undefined
  const cells = (all['cells'] as Record<string, unknown>[]).map((c, i): Cell => ({ type: c['cell_type'] === 'markdown' || c['cell_type'] === 'raw' ? c['cell_type'] : 'code', source: joined(c['source']), outputs: Array.isArray(c['outputs']) ? c['outputs'] : [], ran: typeof c['execution_count'] === 'number', at: places[i]! }))
  return { cells, language: [info, kernel].find((x): x is string => typeof x === 'string' && /^[\w+#-]{1,30}$/.test(x)) ?? 'python', text, all: at, ids: Number(all['nbformat']) > 4 || (Number(all['nbformat']) === 4 && Number(all['nbformat_minor']) >= 5) }
}

const LINE = /^=== Cell (\d+|new), (code|markdown|raw) ===[ \t]*$/, head = (n: number, type: Type): string => `=== Cell ${n}, ${type} ===`
/** The form in which cells are changed: each below a line with its number, without the outputs. */
export function cellsText(nb: Notebook): string {
  if (nb.cells.some((c) => c.source.split(/\r?\n/).some((l) => LINE.test(l)))) throw new Error('A cell of this notebook holds a line that looks like the beginning of a cell, so it can\'t be changed here.')
  return nb.cells.map((c, i) => `${head(i + 1, c.type)}\n${c.source}\n`).join('')
}

const size = (bytes: number): string => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} kB`)
/** Of a line that was written over and over, such as a progress bar, only how it stood at the end. No line of an output can pass for the beginning of a cell. */
const last = (l: string): string => { const own = l.replace(/\r$/, ''), is = own.slice(own.lastIndexOf('\r') + 1); return LINE.test(is) ? ` ${is}` : is }
/** One output in words. Pictures and other data are only named, and of long text the beginning and the end are shown. */
function told(o: unknown, lines: number, signs: number): string {
  if (!isObject(o)) return ''
  const cut = (t: string): string => {
    const all = stripVTControlCharacters(t).trimEnd().split('\n').map(last), some = all.length > lines ? [...all.slice(0, lines - 5), `[${all.length - lines} more lines]`, ...all.slice(-5)] : all, text = some.join('\n')
    return text.length > signs ? `${text.slice(0, signs)}\n[${(text.length - signs).toLocaleString('en')} more characters]` : text
  }
  if (o['output_type'] === 'stream') return cut(joined(o['text']))
  if (o['output_type'] === 'error') { const words = [o['ename'], o['evalue']].filter((x) => typeof x === 'string' && x).join(': '), trace = joined(Array.isArray(o['traceback']) ? o['traceback'].map((l) => `${String(l)}\n`) : ''); return cut(trace.includes(words) || !words ? trace || words : `${trace}${words}`) }
  const data = isObject(o['data']) ? o['data'] : {}, kinds = Object.keys(data), named = kinds.filter((k) => /^(?:image|audio|video)\//.test(k)).map((k) => { const raw = joined(data[k]), name = k.split('/')[1]!.replace(/\+.*$/, '').toUpperCase().slice(0, 12); return `[${k.startsWith('image') ? 'A picture' : k.startsWith('audio') ? 'A sound' : 'A video'}, ${name}, ${size(k.includes('svg') ? raw.length : raw.length * 0.75)}]` })
  const words = joined(data['text/plain']) || joined(data['text/markdown']) || joined(data['text/latex'])
  // "<Figure size 640x480 with 1 Axes>" says nothing beside the picture itself.
  if (named.length) return [...named, ...(words && !/^<[^>]*>$/.test(words.trim()) ? [cut(words)] : [])].join('\n')
  return words ? cut(words) : kinds.length ? `[Something that can't be shown as text: ${kinds.slice(0, 3).join(', ').slice(0, 100)}]` : ''
}
const allTold = (c: Cell, lines: number, signs: number): string => { const some = c.outputs.slice(0, 20).map((o) => told(o, lines, signs)).filter(Boolean); return [...some, ...(c.outputs.length > 20 ? [`[${c.outputs.length - 20} more outputs]`] : [])].join('\n') }
/** What the model reads: the cells, and below each what it printed. */
export function notebookText(nb: Notebook): string {
  return nb.cells.map((c, i) => { const out = c.type === 'code' ? allTold(c, 30, 2_000) : ''; return `${head(i + 1, c.type)}\n${c.source}\n${out ? `--- Output of cell ${i + 1}${c.ran ? '' : ', maybe from an earlier version of it'} ---\n${out}\n` : ''}` }).join('')
}
export const NOTEBOOK_HELP = 'This is a notebook, shown as its cells. Change a cell with edit_file, with its text as it stands here. Outputs can\'t be changed. For a new cell write the line "=== Cell new, code ===" or "=== Cell new, markdown ===" and its text below it, where it belongs. To take a cell out, leave out its line together with its whole text.'

/** The file with its cells as they stand in `next`, which has the form of `cellsText`. What didn't change isn't touched. */
export function writeNotebook(nb: Notebook, next: string): string {
  const now: { n: number | null; type: Type; source: string }[] = []
  let before = ''
  for (const l of next.replace(/\r\n/g, '\n').split(/(?<=\n)/)) {
    const m = LINE.exec(l.replace(/\n$/, '')), last = now.at(-1)
    if (m) now.push({ n: m[1] === 'new' ? null : Number(m[1]), type: m[2] as Type, source: '' }); else if (last) last.source += l; else before += l
  }
  if (before.trim()) throw new Error('A notebook begins with the line of its first cell, such as "=== Cell new, code ===". Nothing was changed.')
  for (const c of now) c.source = c.source.replace(/\n$/, '')
  const same = (a: string, b: string): boolean => a.replace(/\r\n/g, '\n') === b, had = new Set<number>()
  for (const c of now) { if (c.n !== null && (c.n < 1 || c.n > nb.cells.length || had.has(c.n))) c.n = null; if (c.n !== null) had.add(c.n) }
  // Whoever forgets the line of a cell would pour it into the one above.
  for (const [i, c] of nb.cells.entries()) {
    if (had.has(i + 1) || !c.source.trim()) continue
    const above = now.findLast((x) => x.n !== null && x.n <= i), first = c.source.split(/\r?\n/).find((l) => l.trim())!
    if (above && !same(nb.cells[above.n! - 1]!.source, above.source) && above.source.split('\n').includes(first)) throw new Error(`The line "${head(i + 1, c.type)}" is missing in new_text, so cell ${i + 1} would run into the one before it. Nothing was changed. Keep the lines of the cells.`)
  }
  const { text } = nb, eol = /\r\n/.test(text) ? '\r\n' : '\n', unit = /^\{\r?\n([ \t]+)"/.exec(text.trimStart())?.[1] ?? '', json = (v: unknown, depth: number): string => (unit ? JSON.stringify(v, null, unit).replace(/\n/g, eol + unit.repeat(depth)) : JSON.stringify(v))
  const list = (s: string): string[] => s.split(/(?<=\n)/).filter(Boolean)
  const made = (c: { type: Type; source: string }): string => json({ cell_type: c.type, ...(c.type === 'code' ? { execution_count: null } : {}), ...(nb.ids ? { id: randomBytes(4).toString('hex') } : {}), metadata: {}, ...(c.type === 'code' ? { outputs: [] } : {}), source: list(c.source) }, 2)
  const cells = now.map((c): string => {
    const was = c.n === null ? null : nb.cells[c.n - 1]!
    if (!was) return made(c)
    const own = text.slice(...was.at)
    if (same(was.source, c.source) && was.type === c.type) return own
    if (was.type !== c.type) { const { cell_type: _, execution_count: __, outputs: ___, source: ____, ...rest } = JSON.parse(own) as Record<string, unknown>; return json({ cell_type: c.type, ...rest, ...(c.type === 'code' ? { execution_count: null, outputs: [] } : {}), source: list(c.source) }, 2) }
    const all = members(text, was.at), source = all.get('source'), count = all.get('execution_count'), end = was.source.includes('\r\n') ? c.source.replace(/\n/g, '\r\n') : c.source
    if (!source) return json({ ...(JSON.parse(own) as object), source: list(c.source) }, 2)
    // What it printed belongs to the text before. It stays, and the missing number says so.
    const changes: [Range, string][] = [[source, json(text[source[0]] === '"' ? end : list(end), 3)], ...(was.type === 'code' && count ? [[count, 'null'] as [Range, string]] : [])]
    let out = '', at = was.at[0]
    for (const [[a, b], words] of changes.sort((x, y) => x[0][0] - y[0][0])) { out += text.slice(at, a) + words; at = b }
    return out + text.slice(at, was.at[1])
  })
  const [from, to] = nb.all, first = nb.cells[0]?.at, last = nb.cells.at(-1)?.at, gap = first ? text.slice(from + 1, first[0]) : unit ? eol + unit.repeat(2) : '', tail = last ? text.slice(last[1], to - 1) : unit ? eol + unit : ''
  const out = `${text.slice(0, from + 1)}${cells.length ? `${gap}${cells.join(`,${gap}`)}${tail}` : ''}${text.slice(to - 1)}`
  if (readNotebook(out)?.cells.length !== now.length) throw new Error('This change would break the notebook, so nothing was changed.')
  return out
}
const EMPTY = `${JSON.stringify({ cells: [], metadata: { language_info: { name: 'python' } }, nbformat: 4, nbformat_minor: 5 }, null, 1)}\n`
/** What is written as a whole file: cells in the form the model reads, or the JSON of a notebook. */
export function wholeNotebook(text: string, was: Notebook | null): string {
  if (LINE.test(text.trimStart().split(/\r?\n/, 1)[0]!)) return writeNotebook(was ?? readNotebook(EMPTY)!, text.endsWith('\n') ? text : `${text}\n`)
  if (!readNotebook(text)) throw new Error('A notebook is written as its cells. Begin each with a line such as "=== Cell new, code ===" or "=== Cell new, markdown ===", and write its text below it. Nothing was written.')
  return text
}

/** The same as one page, for people. */
export function notebookPage(nb: Notebook, most = 300_000): string {
  const fenced = (t: string, language = ''): string => { const f = '`'.repeat(Math.max(3, ...(t.match(/`+/g) ?? []).map((x) => x.length + 1))); return `${f}${language}\n${t}\n${f}` }
  let left = most
  const out: string[] = []
  for (const [i, c] of nb.cells.entries()) {
    const said = c.type === 'code' ? allTold(c, 30, 2_000) : '', words = c.source.trim() ? (c.type === 'markdown' ? c.source.replace(/!\[([^\]\n]{0,300})\]\(attachment:[^)\n]{0,300}\)/g, (_, name: string) => `*${name || 'A picture'}, kept in the notebook*`) : fenced(c.source.replace(/\n$/, ''), c.type === 'code' ? nb.language : '')) : '', part = [words, ...(said ? [fenced(said, 'output')] : [])].filter(Boolean).join('\n\n')
    if ((left -= part.length) < 0) { out.push(`*${nb.cells.length - i} more cells*`); break }
    if (part) out.push(part)
  }
  return out.join('\n\n')
}
