import type { Doc, Section } from './office.ts'

/** A piece of a document that fits into an answer of a tool. */
export interface Part { label: string; text: string }
const SIZE = 4_000

/** Cuts long chapters at a line, and puts short pages together, so every part has about the same length. */
export function partsOf({ sections }: Doc): Part[] {
  const out: { first: string; last: string; text: string }[] = []
  for (const s of sections.filter((x) => x.text.trim() || x.title)) {
    const head = s.title && !s.text.startsWith('#') ? `[${s.title}]\n` : ''
    const pieces = split(`${head}${s.text.trim()}`)
    for (const [i, text] of pieces.entries()) {
      const last = out.at(-1), name = s.title || short(text)
      if (i === 0 && pieces.length === 1 && last && last.text.length + text.length + 2 <= SIZE) { last.text += `\n\n${text}`; last.last = name } else out.push({ first: name, last: name, text })
    }
  }
  return out.map(({ first, last, text }) => ({ label: first === last ? first : `${first} ... ${last}`, text }))
}
const short = (s: string): string => s.replace(/[#|[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
function split(text: string): string[] {
  const out: string[] = []
  let rest = text
  while (rest.length > SIZE) {
    const cut = [rest.lastIndexOf('\n\n', SIZE), rest.lastIndexOf('\n', SIZE), rest.lastIndexOf('. ', SIZE) + 1, rest.lastIndexOf(' ', SIZE)].find((n) => n > SIZE / 2) ?? SIZE
    out.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).trimStart()
  }
  if (rest || !out.length) out.push(rest)
  return out
}

/** What is where, so a model can choose what to read. In a very long document only every so many parts are named. */
export function outline(parts: Part[], max = 2_500): string {
  const step = Math.max(1, Math.ceil(parts.length / Math.max(4, Math.floor(max / 70)))), wide = Math.max(30, Math.floor((max * step) / parts.length) - 12)
  const lines: string[] = []
  for (let i = 0; i < parts.length; i += step) lines.push(`${i + 1}. ${parts[i]!.label.slice(0, wide)}`)
  return `${lines.join('\n')}${step > 1 ? `\n(Only every ${step}th of ${parts.length} parts is named here.)` : ''}`
}

/** The parts from a number on, as many as fit. */
export function show(parts: Part[], from: number, max: number): string {
  if (from > parts.length) throw new Error(`This document has ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}.`)
  let out = '', n = from
  for (; n <= parts.length; n++) {
    const p = parts[n - 1]!, text = `Part ${n} of ${parts.length}\n${p.text}`
    if (out && out.length + text.length > max - 120) break
    out += (out ? '\n\n' : '') + (text.length > max - 120 ? `${text.slice(0, max - 120)}\n(The rest of this part doesn't fit.)` : text)
  }
  return n <= parts.length ? `${out}\n\n(It goes on with part ${n}.)` : out
}

/** The places where these words stand, the best ones first. */
export function find(parts: Part[], what: string, max: number): string {
  const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const words = [...new Set(fold(what).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1))].slice(0, 12), whole = fold(what).trim()
  if (!words.length) throw new Error('Say which words to look for.')
  const hits: { part: number; score: number; text: string }[] = []
  for (const [i, p] of parts.entries()) {
    const lines = p.text.split('\n')
    for (const [k, line] of lines.entries()) {
      const l = fold(line), n = words.filter((w) => l.includes(w)).length
      if (!n) continue
      const at = Math.max(0, l.indexOf(l.includes(whole) ? whole : words.find((w) => l.includes(w))!) - 120)
      hits.push({ part: i + 1, score: n + (l.includes(whole) ? words.length : 0) - k / 1e4, text: line.length > 320 ? `${at ? '... ' : ''}${line.slice(at, at + 320)} ...` : [line, lines[k + 1] ?? ''].join('\n').trim() })
    }
  }
  if (!hits.length) return `None of these words stand in the document: ${words.join(', ')}. Try others, or read the parts that fit best.`
  const best = Math.floor(Math.max(...hits.map((h) => h.score)))
  const good = hits.filter((h) => h.score >= Math.max(1, best / 2) - 1).sort((a, b) => b.score - a.score || a.part - b.part)
  let out = `${good.length} ${good.length === 1 ? 'place' : 'places'} found.`
  for (const h of good) { const l = `\n\nPart ${h.part}:\n${h.text}`; if (out.length + l.length > max - 60) { out += '\n\n(There are more places. Look for something more exact.)'; break } out += l }
  return out
}
export const textLength = (doc: Doc): number => doc.sections.reduce((n: number, s: Section) => n + s.text.length, 0)
