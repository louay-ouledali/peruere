import { isNotebook, LARGEST_NOTEBOOK, notebookText, readNotebook } from '../files/notebook.ts'
import { closeSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync, type Dirent } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import vm from 'node:vm'
import { fitted } from './fit.ts'
import { isSecret, SKIPPED } from './place.ts'

const LARGEST = 10e6
type Encoding = 'utf8' | 'utf8-mark' | 'utf16' | 'latin1'
export interface TextFile { text: string; encoding: Encoding }

/** Reads a text file so that writing it back gives the same bytes. null when it isn't text. */
export function decode(data: Buffer): TextFile | null {
  if (data[0] === 0xff && data[1] === 0xfe) return { text: data.toString('utf16le', 2), encoding: 'utf16' }
  if (data.subarray(0, 8_192).includes(0)) return null
  const mark = data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(mark ? data.subarray(3) : data), encoding: mark ? 'utf8-mark' : 'utf8' } } catch { return { text: data.toString('latin1'), encoding: 'latin1' } }
}
/** A PDF, a picture, a document of Office or a program: something that can't be shown line by line. */
export function notText(full: string): boolean {
  const f = openSync(full, 'r'), b = Buffer.alloc(8_192)
  try { const head = b.subarray(0, readSync(f, b, 0, b.length, 0)); return head.subarray(0, 1_024).includes('%PDF-') || !decode(head) } finally { closeSync(f) }
}
export function encode({ text, encoding }: TextFile): Buffer {
  if (encoding === 'utf16') return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
  if (encoding === 'utf8-mark') return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')])
  if (encoding === 'latin1') { if (/[^\u0000-\u00ff]/.test(text)) throw new Error('This file is stored in an old format that can\'t hold these characters.'); return Buffer.from(text, 'latin1') }
  return Buffer.from(text, 'utf8')
}

export function open(full: string): TextFile {
  let info
  try { info = statSync(full) } catch { throw new Error('This file was not found.') }
  if (info.isDirectory()) throw new Error('This is a folder. Use list_files.')
  if (info.size > (isNotebook(full) ? LARGEST_NOTEBOOK : LARGEST)) throw new Error('This file is larger than 10 MB. Use search to find the part you need.')
  const file = decode(readFileSync(full))
  if (!file) throw new Error('This is not a text file.')
  return file
}
export function save(full: string, file: TextFile): void {
  const data = encode(file)
  mkdirSync(path.dirname(full), { recursive: true })
  writeFileSync(full, data)
}

/** Part of a file with its line numbers. */
export function show(text: string, from = 1, count = 400, maxChars = 24_000): string {
  if (!text) return 'The file is empty.'
  const lines = text.split(/\r\n|\n|\r/)
  if (lines.at(-1) === '') lines.pop()
  const start = Math.max(1, from)
  if (start > lines.length) return `The file has only ${lines.length} lines.`
  const out: string[] = []
  let size = 0, at = start
  for (; at <= lines.length && at < start + count; at++) {
    const line = lines[at - 1]!
    const row = `${at}\t${line.length > 2_000 ? `${line.slice(0, 2_000)} [line cut, ${line.length} characters]` : line}`
    if (size + row.length > maxChars && out.length) break
    out.push(row)
    size += row.length + 1
  }
  if (at <= lines.length) out.push(`[Lines ${start} to ${at - 1} of ${lines.length}. Read on with from: ${at}.]`)
  return out.join('\n')
}

/** `line`: where it begins, and `lines`: how long it is now, when it is one place. `fitted`: only the spaces were wrong, so those of the file were taken. */
export interface Replaced { text: string; count: number; line?: number; lines?: number; fitted?: true; /** What was put in, where the line numbers of read_file had to be taken off first. */ fresh?: string }
/** The numbers read_file writes before each line. Small models copy them along. Only when every line has one, so no text that begins with a number is touched. */
function unnumbered(text: string): string | null {
  const lines = text.split('\n'), full = lines.filter((l) => l.trim())
  return full.length && full.every((l) => /^\s*\d+\t/.test(l)) ? lines.map((l) => l.replace(/^\s*\d+\t/, '')).join('\n') : null
}
/** The same for a whole file that takes the place of another: only when its lines are counted from 1 on, those of the old file were not, and a third of them stand in the old file. So a new table with a number in front stays one. */
export function uncounted(text: string, old: string): string {
  const counted = (t: string): boolean => { const l = t.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'); return l.length > 1 && l.every((x, i) => x.startsWith(`${i + 1}\t`)) }
  if (!counted(text) || counted(old)) return text
  const lines = (t: string): string[] => t.split(/\r?\n/).filter((l) => l.trim()), bare = text.replace(/^\d+\t/gm, ''), had = new Set(lines(old)), now = lines(bare)
  return now.filter((l) => had.has(l)).length * 3 >= now.length ? bare : text
}
/** Replaces one exact piece of text, whatever line endings the file has. Everything else stays byte for byte. `name` tells whether spaces mean something in this file. */
export function replace(text: string, old: string, fresh: string, all = false, name = ''): Replaced {
  if (!old) throw new Error('old_text is empty. Copy the text to replace from the file.')
  const norm = (s: string): string => s.replace(/\r\n/g, '\n')
  if (norm(old) === norm(fresh)) throw new Error('Nothing was changed: old_text and new_text are the same. If this place is right as it is, leave it out and go on with the next place that has to change. new_text is how it should read afterwards.')
  const find = new RegExp(norm(old).split('\n').map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\r?\\n'), 'g')
  const hits = [...text.matchAll(find)]
  const near = hits.length ? null : fitted(text, norm(old), norm(fresh), name)
  if (near) return { ...near, count: 1, fitted: true }
  const plain = hits.length ? null : unnumbered(norm(old))
  if (plain) { const put = unnumbered(norm(fresh)) ?? norm(fresh); return { ...replace(text, plain, put, all, name), fresh: put } }
  if (!hits.length) throw new Error(`old_text was not found in the file.${nearest(text, norm(old))}`)
  if (hits.length > 1 && !all) throw new Error(`old_text was found ${hits.length} times. Add more lines around it so it is found once, or set all to true.`)
  const crlf = (s: string): boolean => /\r\n/.test(s)
  const fileCrlf = (text.match(/\r\n/g)?.length ?? 0) * 2 > (text.match(/\n/g)?.length ?? 0)
  let out = '', last = 0
  for (const h of hits) {
    const eol = (h[0].includes('\n') ? crlf(h[0]) : fileCrlf) ? '\r\n' : '\n'
    out += text.slice(last, h.index) + norm(fresh).replaceAll('\n', eol)
    last = h.index + h[0].length
  }
  return { text: out + text.slice(last), count: hits.length }
}

/** Several changes of one file, one after the other. When one of them can't be made, none is. */
export function replaceAll(text: string, changes: { old_text: string; new_text: string; all?: boolean }[], name = ''): { text: string; done: Replaced[] } {
  const done: Replaced[] = []
  let now = text
  for (const [i, c] of changes.entries()) {
    try { const r = replace(now, c.old_text, c.new_text, c.all, name); now = r.text; done.push(r) } catch (e) {
      if (changes.length === 1) throw e
      throw new Error(`Change ${i + 1} of ${changes.length} can't be made, so none of them was. ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return { text: now, done }
}

/** Small models often get the spaces wrong. Showing the real lines lets them try again without reading the whole file. */
function nearest(text: string, old: string): string {
  const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()
  const lines = text.split(/\r?\n/), wanted = old.split('\n').map(flat)
  while (wanted.length && !wanted[0]) wanted.shift()
  while (wanted.length && !wanted.at(-1)) wanted.pop()
  if (!wanted.length || lines.length > 50_000) return ''
  const flats = lines.map(flat)
  const spots = flats.flatMap((l, i) => (l === wanted[0] && wanted.every((w, k) => flats[i + k] === w) ? [i] : []))
  if (spots.length) return ` The spaces differ. The file has exactly this, from line ${spots[0]! + 1}:\n${lines.slice(spots[0]!, spots[0]! + wanted.length).join('\n')}`
  const first = flats.findIndex((l) => l.length > 3 && l === wanted.find((w) => w.length > 3))
  return first < 0 ? ' Read the file again first.' : ` The closest place is line ${first + 1}:\n${show(text, Math.max(1, first - 1), Math.min(40, wanted.length + 4), 4_000)}`
}

interface Walked { files: string[]; cut: boolean }
/** Names of the files below a folder, with forward slashes, without what is made by tools. Links are not followed. */
export async function walk(root: string, limit = 20_000): Promise<Walked> {
  const files: string[] = []
  const queue = ['']
  while (queue.length) {
    const at = queue.shift()!
    let entries: Dirent[]
    try { entries = await readdir(path.join(root, at), { withFileTypes: true }) } catch { continue }
    entries.sort((a, b) => (a.name < b.name ? -1 : 1))
    for (const e of entries) {
      const name = at ? `${at}/${e.name}` : e.name
      if (e.isDirectory()) { if (!SKIPPED.has(e.name)) queue.push(name) } else if (e.isFile()) { if (files.length >= limit) return { files, cut: true }; files.push(name) }
    }
  }
  return { files, cut: false }
}

/** A model that asked for *.js in a folder of .mjs files looks elsewhere when it only hears no. So it hears what is there. */
async function nothingLike(root: string, files: string[]): Promise<string> {
  if (!files.length) { if (!(await stat(root).catch(() => null))?.isDirectory()) throw new Error('This folder was not found.'); return 'There are no files here yet.' }
  return `No file has a name like this. ${files.length > 30 ? `There are ${files.length} files, such as` : 'These are here'}:\n${files.slice(0, 30).join('\n')}`
}
export async function list(root: string, pattern?: string): Promise<string> {
  if (pattern) {
    const { files, cut } = await walk(root)
    const hits = files.filter((f) => matches(f, pattern))
    return [...hits.slice(0, 300), ...(hits.length > 300 ? [`[${hits.length - 300} more. Use a narrower pattern.]`] : []), ...(cut ? ['[This folder is very large, so not all of it was looked at.]'] : [])].join('\n') || await nothingLike(root, files)
  }
  const out: string[] = []
  const go = async (at: string, depth: number): Promise<void> => {
    let entries: Dirent[]
    try { entries = await readdir(path.join(root, at), { withFileTypes: true }) } catch (e) { if (at) return; throw (e as { code?: string }).code === 'ENOTDIR' ? new Error('This is a file. Use read_file.') : new Error('This folder was not found.') }
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || (a.name < b.name ? -1 : 1))
    for (const [i, e] of entries.entries()) {
      if (out.length >= 300 || (depth > 0 && i >= 40)) { out.push(`${'  '.repeat(depth)}[${entries.length - i} more]`); return }
      if (!e.isDirectory()) { out.push(`${'  '.repeat(depth)}${e.name}`); continue }
      const skipped = SKIPPED.has(e.name)
      out.push(`${'  '.repeat(depth)}${e.name}/${skipped ? '  [not shown]' : ''}`)
      if (!skipped && depth < 2) await go(at ? `${at}/${e.name}` : e.name, depth + 1)
    }
  }
  await go('', 0)
  return out.join('\n') || 'The folder is empty.'
}
function matches(name: string, pattern: string): boolean {
  const p = pattern.replaceAll('\\', '/').replace(/^\.\//, '')
  return path.posix.matchesGlob(name, p) || (!p.includes('/') && path.posix.matchesGlob(name.split('/').at(-1)!, p)) || (!/[*?[{]/.test(p) && name.toLowerCase().includes(p.toLowerCase()))
}

/** Looks for text in all files of a folder. Files that may hold secrets stay closed. */
export async function search(root: string, pattern: string, files?: string, signal?: AbortSignal): Promise<string> {
  if (!pattern) throw new Error('Say what to search for.')
  let find: RegExp
  try { find = new RegExp(pattern, 'i') } catch { find = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }
  const single = await stat(root).then((s) => s.isFile(), () => { throw new Error('This folder was not found.') })
  const { files: names, cut } = single ? { files: [''], cut: false } : await walk(root)
  const wanted = files ? names.filter((f) => matches(f, files)) : names
  const hidden = wanted.filter((f) => isSecret(f)).length
  // A pattern can be written so that it takes years. In here it is stopped after a moment.
  const box = vm.createContext({ find, lines: [] as string[] })
  const test = new vm.Script('lines.flatMap((l, i) => (l.length < 5000 && find.test(l) ? [i] : []))')
  const out: string[] = []
  let hits = 0, spent = 0
  for (const name of wanted) {
    if (signal?.aborted) throw new Error('Stopped.')
    if (isSecret(name)) continue
    const full = path.join(root, name)
    let file: TextFile | null
    const notebook = isNotebook(full)
    try { if ((await stat(full)).size > (notebook ? LARGEST_NOTEBOOK : 2e6)) continue; file = decode(await readFile(full)) } catch { continue }
    if (!file) continue
    // Of a notebook the cells are searched, with the numbers of the lines as they are read.
    const nb = notebook ? readNotebook(file.text) : null, lines = (nb ? notebookText(nb) : file.text).split(/\r\n|\n/)
    box.lines = lines
    let found: number[]
    const start = Date.now()
    try { found = test.runInContext(box, { timeout: 1_000 }) as number[] } catch { throw new Error('This pattern takes too long. Use a simpler one.') }
    if ((spent += Date.now() - start) > 10_000) throw new Error('This search takes too long. Use a simpler pattern, or a smaller folder.')
    if (!found.length) continue
    hits += found.length
    if (out.length < 100) for (const i of found.slice(0, 20)) out.push(`${name || path.basename(root)}:${i + 1}: ${lines[i]!.trim().slice(0, 240)}`)
  }
  const notes = [...(hits > out.length ? [`[${hits} places in all. Search for something narrower to see the others.]`] : []), ...(hidden ? [`[${hidden} ${hidden === 1 ? 'file' : 'files'} that may hold passwords or keys ${hidden === 1 ? 'was' : 'were'} left out.]`] : []), ...(cut ? ['[This folder is very large, so not all of it was searched.]'] : [])]
  return [...(out.length ? out : ['Nothing was found.']), ...notes].join('\n')
}
