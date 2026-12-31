import { unmarked, type ChatFile, type Message, type PaperKind, type WebSource } from '@app/shared'
import { cleanName } from '../control/files.ts'
import type { Inlay } from '../files/make/html.ts'
import { documentOf, inlayOf, type Made, type Tools } from '../files/make/make.ts'
import { blocks, said, type Block, type Run } from '../files/make/markdown.ts'

const CODE = /(?:^|\n)[ \t]*(`{3,}|~{3,})[^]*?(?:\n[ \t]*\1[`~]*[ \t]*(?=\n|$)|$)|(`+)(?!`)[^]*?[^`]\2(?!`)/.source
const FORMULA = new RegExp(`${CODE}|\\\\\\[([^]{1,5000}?)\\\\\\]|\\$\\$([^$]{1,5000}?)\\$\\$|(\\\\begin\\{(equation|align|gather|multline|eqnarray|alignat)(\\*?)\\}[^]{1,5000}?\\\\end\\{\\6\\7\\})|\\\\\\(([^\\n]{1,2000}?)\\\\\\)|(?<![\\\\$\\p{L}\\p{N}])\\$(?![\\s$])((?:\\\\.|[^$\\\\\\n\`]){1,2000}?)(?<![\\s\\\\])\\$(?![\\p{L}\\p{N}$])`, 'gu')
/** Words after each other and nothing of a formula: that was about money. */
const MONEY = /^\d[\d.,]*\s+\p{L}{2,}|\p{L}{3,}\s+\p{L}{2,}/u
const code = (t: string): string => (t.includes('`') ? `\`\` ${t.replaceAll('``', '` `')} \`\`` : `\`${t}\``)
/** Formulas stand in a file as they were written. As code, or the reading of the text would take their signs for something else. */
export function plainFormulas(text: string): { text: string; found: boolean } {
  let found = false
  if (!/\$|\\[([]|\\begin/.test(text)) return { text, found }
  const out = text.replace(FORMULA, (all: string, ...m: (string | undefined)[]) => {
    const large = m[2] ?? m[3] ?? m[4], small = m[7] ?? m[8]
    if (large !== undefined) {
      found = true
      const one = large.trim()
      return one.includes('\n') ? `\n\n~~~~~\n${one}\n~~~~~\n\n` : code(one)
    }
    if (small === undefined || (m[8] !== undefined && !/[\\^_=]/.test(small) && MONEY.test(small))) return all
    found = true
    return code(small.trim())
  })
  return { text: out, found }
}

type Said = Pick<Message, 'id' | 'role' | 'text' | 'at' | 'state' | 'files' | 'steps' | 'added' | 'web'>
export interface PaperOf { title: string; /** All messages of the chat: an answer can name a page that an earlier one found. */ messages: Said[]; /** Only this answer. */ only?: string; as: PaperKind; data: (f: ChatFile) => { type: string; data: Buffer } | null }
/** What stands in no file, or not as it was seen. It is said at the end, so nothing is missing without a word. */
interface Left { formulas: boolean; drawings: boolean; cards: boolean; steps: boolean; pictures: Set<string>; stopped: boolean }

const words = (text: string, look: Omit<Run, 'text'> = {}): Block => ({ is: 'words', runs: [{ text, ...look }] })
/** What the user typed. It isn't Markdown, so every line and every sign stays. */
const typed = (text: string): Block[] => unmarked(text).replace(/\r\n?/g, '\n').split(/\n{2,}/).flatMap((t) => (t.trim() ? [words(t.replace(/^\n+|\s+$/g, ''))] : []))
/** Numbers in the text that name a page. What stands in code is none. */
function cited(all: Block[]): number[] {
  const out = new Set<number>(), look = (r: Run[]): void => { for (const x of r) if (!x.code && !x.link) for (const m of x.text.matchAll(/\[(\d{1,4}(?:\s*,\s*\d{1,4}){0,20})\]/g)) for (const n of m[1]!.split(',')) out.add(Number(n)) }
  for (const b of all) if (b.is === 'table') for (const row of b.rows) row.forEach(look); else if ('runs' in b) look(b.runs)
  return [...out]
}

/** Builds the document. `under`: how deep its headings begin, because in a whole chat the names of the speakers stand above them. */
function answerOf(text: string, files: ChatFile[], under: number, left: Left, picture: (name: string) => Inlay | null): Block[] {
  const { text: plain, found } = plainFormulas(unmarked(text))
  left.formulas ||= found
  // The same picture once: many answers name the file they made.
  const shown = new Set<string>(), see = (name: string, alt: string): Block => { shown.add(name.toLowerCase()); if (picture(name)) return { is: 'picture', name, alt }; left.pictures.add(alt || name); return words(`[Picture: ${alt || name}]`, { italic: true }) }
  const out = blocks(plain).map((b): Block => (b.is === 'heading' ? { ...b, level: Math.min(6, b.level + under) } : b.is === 'picture' ? see(b.name.replace(/^\.\//, ''), b.alt) : b))
  left.drawings ||= /^[ \t]*(?:`{3,}|~{3,})[ \t]*mermaid\b/im.test(text)
  return [...out, ...filesOf(files.filter((f) => !shown.has(f.name.toLowerCase())), see)]
}
const filesOf = (files: ChatFile[], see: (name: string, alt: string) => Block): Block[] => files.map((f) => (f.kind === 'picture' || f.type === 'image/svg+xml' ? see(f.name, f.name) : words(`[File: ${f.name}]`, { italic: true })))

/** One answer, or a whole chat, as Word or PDF. Everything in it is words and data: nothing is run or fetched. */
export async function paperOf(o: PaperOf, t: Pick<Tools, 'browser' | 'signal'>): Promise<Made> {
  const { messages, only } = o, chosen = only === undefined ? messages : messages.filter((m) => m.id === only)
  if (only !== undefined && chosen[0]?.role !== 'assistant') throw new Error('This answer is no longer there.')
  if (chosen.some((m) => m.state === 'streaming')) throw new Error('The answer is still being written. Save it when it is done.')
  const left: Left = { formulas: false, drawings: false, cards: false, steps: false, pictures: new Set(), stopped: false }, known = new Map(messages.flatMap((m) => (m.files ?? []).map((f) => [f.name.toLowerCase(), f] as const))), read = new Map<string, Inlay | null>()
  const picture = (name: string): Inlay | null => { const key = name.toLowerCase(), had = read.get(key); if (had !== undefined) return had; const f = known.get(key), is = f ? inlayOf(o.as, o.data(f)) : null; read.set(key, is); return is }
  const sources = new Map<number, WebSource>()
  for (const m of messages) for (const f of [...(m.steps ?? []).flatMap((s) => s.calls.map((c) => c.web)), m.web]) for (const s of f?.sources ?? []) sources.set(s.n, s)

  // In a file nobody can press a number, so the addresses stand in the list a research brings along.
  const addresses = (text: string): string => text.replace(/^- \[(\d{1,4})\] (.*)$/gm, (all, n: string) => { const a = sources.get(Number(n))?.address; return a && !all.includes(a) ? `${all}, ${a}` : all })
  const out: Block[] = [], under = only === undefined ? 2 : 0, day = (at: string): string => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  if (only === undefined) { out.push({ is: 'heading', level: 1, runs: [{ text: o.title }] }); if (chosen[0]) out.push(words(day(chosen[0].at))) }
  let speaker: string | null = null, any = false
  const speak = (who: 'You' | 'AI', all: Block[]): void => { if (!all.length) return; any = true; if (only === undefined && speaker !== who) out.push({ is: 'heading', level: 2, runs: [{ text: who }] }); speaker = who; out.push(...all) }
  for (const m of chosen) {
    if (m.role === 'user') { speak('You', [...typed(m.text), ...answerOf('', m.files ?? [], under, left, picture)]); continue }
    // Of one answer its last words are the answer. What it said on the way was about the way.
    const parts = (only !== undefined && m.text.trim() ? [m.text] : [...(m.steps ?? []).map((s) => s.text), m.text]).map(addresses)
    for (const [i, text] of parts.entries()) {
      if (only === undefined) for (const a of m.added ?? []) if (a.step === i) speak('You', typed(a.text))
      speak('AI', answerOf(text, i === parts.length - 1 ? m.files ?? [] : [], under, left, picture))
    }
    if (m.steps?.some((s) => s.calls.length)) left.steps = true
    if ([...(m.steps ?? []).flatMap((s) => s.calls.map((c) => c.web)), m.web].some((f) => f?.cards.length)) left.cards = true
    if (m.state !== 'done') left.stopped = true
  }
  if (!any) throw new Error('Nothing was said in there yet.')

  const pages = cited(out).flatMap((n) => sources.get(n) ?? []).sort((a, b) => a.n - b.n)
  // A research has its own list.
  const listed = only !== undefined && /^- \[\d{1,4}\] /m.test(chosen[0]!.text)
  if (pages.length && !listed) { out.push({ is: 'heading', level: 2, runs: [{ text: 'Sources' }] }); for (const s of pages) out.push({ is: 'words', runs: [{ text: `[${s.n}] ${s.title.replace(/\s+/g, ' ').trim()}, ` }, { text: s.address, ...(/^https?:\/\/[^\s"<>]+$/i.test(s.address) ? { link: s.address } : {}) }] }) }

  const notes = [
    left.stopped && (only === undefined ? 'Some answers were not finished.' : 'This answer was not finished.'), left.formulas && 'Formulas stand here as they were written.', left.drawings && 'Drawings stand here as the text they are made of.',
    left.pictures.size > 0 && `${left.pictures.size === 1 ? 'One picture is' : `${left.pictures.size} pictures are`} only named here, because ${left.pictures.size === 1 ? 'it' : 'they'} could not be put into this file.`,
    left.cards && 'Pictures and cards from the web that the app showed are not in this file.', left.steps && only === undefined && 'What the AI did with its tools is not in this file.',
  ].filter((n): n is string => !!n)
  if (notes.length) out.push({ is: 'line' }, words(notes.join(' '), { italic: true }))

  const first = out.find((b) => b.is === 'heading'), title = (only !== undefined && first?.is === 'heading' && said(first.runs).trim()) || o.title.trim() || 'Chat'
  return documentOf(cleanName(`${[...title].slice(0, 80).join('')}.${o.as}`), title, out, picture, t)
}
