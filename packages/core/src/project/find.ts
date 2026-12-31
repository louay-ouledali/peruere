import type { FoundFile, FoundPlace, FoundWords, ReplaceAt } from '@app/shared'
import { encode } from '../agent/files.ts'
import type { Place } from '../agent/place.ts'
import { counts } from '../schedule/remarks.ts'
import { safe } from './changes.ts'
import { markOf } from './pieces.ts'
import { namesIn } from './todos.ts'
import { read, writeAll } from './uses.ts'

/** So many places it gives back, and so many of one file. */
const MOST = 1_000, MOST_IN_ONE = 200, MOST_FILES = 20_000, AT_ONCE = 16, BEFORE = 60, SHOWN = 240
/** So long it looks at most, because somebody waits for it. */
const MS = 4_000
const CHANGED = 'A file changed since you looked, so nothing was replaced. Look at the places again.', END = /\r\n|\r|\n/

/** Plain words as a pattern. Whoever types only small letters means the large ones too. */
const patternOf = (words: string): RegExp => new RegExp(words.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), words === words.toLowerCase() ? 'giu' : 'gu')
/** All places in one text. Of a long line only the part around the words is shown. */
export function placesIn(text: string, words: string, most = Infinity): { places: FoundPlace[]; all: number } {
  const find = patternOf(words), places: FoundPlace[] = []
  let all = 0
  if (words && !END.test(words)) for (const [i, l] of text.split(END).entries()) for (const m of l.matchAll(find)) {
    if (++all > most) continue
    const space = /^\s*/.exec(l)![0].length, start = Math.min(m.index, m.index > space + BEFORE + 40 ? m.index - BEFORE : space), cut = start > space ? '…' : ''
    const shown = cut + l.slice(start, start + SHOWN).trimEnd(), from = m.index - start + cut.length
    places.push({ line: i + 1, col: m.index + 1, text: shown, from: Math.min(from, shown.length), to: Math.min(from + m[0].length, shown.length) })
  }
  return { places, all }
}
/** Words in the files of a project. Code that somebody writes by hand comes first, because it may not get through all of them. */
export async function findIn(place: Place, words: string, signal: AbortSignal): Promise<FoundWords> {
  if (!words.trim()) return { files: [], more: false }
  const began = Date.now(), names = (await namesIn(place)).map((n) => ({ n, own: counts(n) })).sort((a, b) => Number(b.own) - Number(a.own) || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0)), files: FoundFile[] = []
  let more = names.length > MOST_FILES, size = 0
  for (let i = 0; i < Math.min(names.length, MOST_FILES); i += AT_ONCE) {
    if (signal.aborted) throw new Error('Another search began.')
    if (size >= MOST || Date.now() - began > MS) { more = true; break }
    const part = names.slice(i, Math.min(i + AT_ONCE, MOST_FILES)), texts = await Promise.all(part.map(({ n }) => read(place, n)))
    for (const [k, f] of texts.entries()) {
      if (!f) continue
      const is = placesIn(f.text, words, MOST_IN_ONE)
      if (is.all) { files.push({ path: part[k]!.n, mark: markOf(f.data), ...is }); size += is.places.length }
    }
  }
  return { files, more }
}
/** Puts other words in their place, in all of these files at once or in none. */
export async function replaceIn(place: Place, r: { words: string; to: string; only: ReplaceAt[] }, save: (names: string[], change: () => void) => Promise<string>): Promise<{ taken: string; places: number; files: number }> {
  const { words, to } = r, find = patternOf(words), next = new Map<string, { full: string; was: Buffer; data: Buffer }>()
  if (!words.trim() || END.test(words) || END.test(to)) throw new Error('Choose words that stand in one line.')
  const known = new Set(await namesIn(place))
  let places = 0
  for (const o of r.only) {
    const f = known.has(o.path) ? await read(place, o.path) : null, full = safe(place, o.path)
    if (!f || !full || next.has(o.path) || markOf(f.data) !== o.mark) throw new Error(CHANGED)
    const left = o.at && new Set(o.at.map((a) => `${a.line}:${a.col}`))
    let here = 0
    // The line ends are kept as they are, each its own.
    const text = f.text.split(/(\r\n|\r|\n)/).map((l, i) => (i % 2 ? l : l.replace(find, (m: string, at: number) => { if (left && !left.delete(`${i / 2 + 1}:${at + 1}`)) return m; here++; return to }))).join('')
    if (left?.size) throw new Error(CHANGED)
    if (text !== f.text) { places += here; next.set(o.path, { full, was: f.data, data: encode({ text, encoding: f.encoding }) }) }
  }
  if (!next.size) throw new Error('Nothing would be different.')
  return { taken: await writeAll(place, next, save, CHANGED), places, files: next.size }
}
