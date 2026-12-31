import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { OpenNote, OpenNotes } from '@app/shared'
import { decode, walk } from '../agent/files.ts'
import type { Place } from '../agent/place.ts'
import { counts } from '../schedule/remarks.ts'
import { gitText, topOf } from '../team/git.ts'
import { safe } from './changes.ts'
import { oneLine } from './history.ts'

const LARGEST = 500_000, LONGEST = 2_000, MOST = 200, MOST_FILES = 20_000, WORDS = 300
/** So long it looks at most, because somebody waits for it. */
const MS = 4_000
/** The word has to stand first in a comment and in capitals, as people write it. A sign inside of an address or a word begins none. */
// The words take every sign, also the rare ends of a line. If they could fail there, a line of blanks would be tried in billions of ways.
const NOTE = /(?:^|\s)(\/\/+|#+|--|\/\*+|<!--|\{\/\*|(?<=^\s*)(?:\*|;+|%+))\s*@?(TODO|FIXME|HACK|XXX)\b(?:\s*\(([^)]*)\))?\s*[:\-]?\s*([^]*?)\s*(?:\*\/\}?|-->)?\s*$/

const ENDS = /\*\/\}?|-->/, OWN = /^\s*(\/\/+|#+|--|;+|%+)\s?(.*)$/
/** The lines below that belong to the same remark, as long as there is room for them. An empty line, a new note or a tag such as @param ends it. */
function goesOn(lines: string[], at: number, sign: string, room: number): string[] {
  const block = /[*<]/.test(sign), out: string[] = []
  if (block ? ENDS.test(lines[at]!) : !lines[at]!.trimStart().startsWith(sign)) return out
  // A block that has no end nearby is none, and what follows is code.
  if (block && !lines.slice(at + 1, at + 60).some((l) => ENDS.test(l))) return out
  for (let i = at + 1, size = 0; i < lines.length && size < room; i++) {
    const l = lines[i]!, own = block ? null : OWN.exec(l), end = block ? ENDS.exec(l) : null
    if (l.length > LONGEST || (!block && (!own || own[1] !== sign)) || NOTE.test(l)) break
    const words = (own ? own[2]! : (end ? l.slice(0, end.index) : l).replace(/^\s*\*+(?!\/)/, '')).trim()
    if (!words || words.startsWith('@')) break
    out.push(words); size += words.length + 1
    if (end) break
  }
  return out
}
export function notesIn(text: string): Omit<OpenNote, 'path'>[] {
  if (!/TODO|FIXME|HACK|XXX/.test(text)) return []
  const lines = text.split(/\r\n|\r|\n/)
  return lines.flatMap((l, i): Omit<OpenNote, 'path'>[] => {
    const m = l.length <= LONGEST ? NOTE.exec(l) : null
    return m ? [{ line: i + 1, kind: m[2] as OpenNote['kind'], text: oneLine([m[3] ? `(${m[3]})` : '', m[4], ...goesOn(lines, i, m[1]!, WORDS - m[4]!.length)].filter(Boolean).join(' '), WORDS) }] : []
  })
}
/** All files of a project that Git doesn't pass over. Without Git those that aren't in a folder for packages or for what was built. */
export async function namesIn(place: Place): Promise<string[]> {
  const listed = topOf(place.root) ? await gitText(place.root, ['ls-files', '-z', '-co', '--exclude-standard', '--deduplicate', '--', '.'], 64e6) : null
  return listed === null ? (await walk(place.root, MOST_FILES)).files : listed.split('\0').filter(Boolean)
}
/** The open notes of a project. What Git passes over, files that may hold keys and those nobody wrote by hand are left out. */
export async function todosOf(place: Place): Promise<OpenNotes> {
  const began = Date.now(), names = (await namesIn(place)).filter(counts), files: { name: string; at: number }[] = []
  let more = names.length > MOST_FILES
  for (let i = 0; i < Math.min(names.length, MOST_FILES); i += 100) {
    // A link could lead out of the folder, and is no file here.
    const part = await Promise.all(names.slice(i, Math.min(i + 100, MOST_FILES)).map(async (name) => { const is = await lstat(path.join(place.root, name)).catch(() => null); return is?.isFile() && is.size <= LARGEST ? [{ name, at: is.mtimeMs }] : [] }))
    files.push(...part.flat())
  }
  files.sort((a, b) => b.at - a.at || (a.name < b.name ? -1 : 1))
  const all: OpenNote[] = []
  for (const f of files) {
    if (all.length > MOST || Date.now() - began > MS) { more = true; break }
    const full = safe(place, f.name)
    if (!full) continue
    try { all.push(...notesIn(decode(await readFile(full))?.text ?? '').map((n) => ({ path: f.name, ...n }))) } catch { /* deleted meanwhile */ }
  }
  return { all: all.slice(0, MOST), more: more || all.length > MOST }
}
