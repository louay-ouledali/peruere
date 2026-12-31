/**
 * Finds what is more than words in an answer: a letter somebody will send, and a plan somebody will follow. Both get a card of their own.
 * The model is asked to put them into a block. Many models forget it, and old chats have none, so what surely is one is found without a block too.
 */
import { ANSWERS_LINE, ANSWERS_WHICH } from '@app/shared'
export interface Letter { to: string; subject: string; text: string; /** The mail this one answers. Read from its first line, and never shown or copied. */ answers?: { service: string; item: string } }
/** A heading of a plan, or a step below it. */
export interface PlanRow { id: string; head: boolean; text: string; done: boolean }
export type Piece = { is: 'words'; text: string } | { is: 'letter'; letter: Letter; /** It is still being written. */ open: boolean } | { is: 'plan'; rows: PlanRow[]; open: boolean }

const MAIL = /^(e-?mail|mail|letter|message|brief|lettre|courrier|carta)$/i, PLAN = /^(plan|itinerary|agenda|schedule)$/i
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w-]*)[^`]*$/
const TO = /^\W*(to|an|à|para)\W*:\W*(?<is>.*)$/i, SUBJECT = /^\W*(subject|betreff|objet|asunto|re)\W*:\W*(?<is>.*)$/i
const HELLO = /^(dear|hello|hi|hey|good (morning|afternoon|evening)|to whom it may concern|sehr geehrte\w*|liebe[rs]?|guten (tag|morgen|abend)|hallo|bonjour|madame|monsieur|chers?|chères?|estimad[oa]s?|hola|buenos días)(?![\p{L}\d]).{0,70}$/iu
const BYE = /^(((with )?(kind|best|warm|warmest) (regards|wishes)|regards|(yours )?(sincerely|faithfully|truly)|yours|many thanks|thank you|thanks|cheers|mit (freundlichen|besten|lieben) grüßen|(freundliche|viele|beste|liebe|herzliche) grüße|cordialement|bien (à vous|cordialement)|(meilleures )?salutations|atentamente|(un )?(cordial )?saludos?)( (in advance|and best regards))?)[,.!]?$/i
/** Letters are sent as plain words, so the signs of Markdown go. */
const bare = (s: string): string => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,4} +/gm, '').replace(/\\([*_#])/g, '$1')
const clean = (s: string): string => bare(s).replace(/^[*_\s]+|[*_\s]+$/g, '').replace(/^\[.*\]$/, '')

export function letterOf(text: string): Letter {
  const lines = text.replace(/\r/g, '').split('\n'), out: Letter = { to: '', subject: '', text: '' }
  while (lines.length) {
    const l = lines[0]!, to = TO.exec(l)?.groups?.['is'], subject = SUBJECT.exec(l)?.groups?.['is'], answers = ANSWERS_LINE.exec(l)?.groups?.['is']
    if (answers !== undefined) { const which = ANSWERS_WHICH.exec(answers); if (which) out.answers = { service: which[1]!, item: which[2]! } }
    else if (to !== undefined && !out.to) out.to = clean(to); else if (subject !== undefined && !out.subject) out.subject = clean(subject); else if (l.trim()) break
    lines.shift()
  }
  out.text = bare(lines.join('\n')).trim()
  return out
}
export const letterText = (l: Letter): string => [l.to && `To: ${l.to}`, l.subject && `Subject: ${l.subject}`, (l.to || l.subject) && ' ', l.text].filter(Boolean).join('\n').replace(/^ $/m, '')

const HEAD = /^ {0,3}#{1,5}\s+(.+?)\s*#*$/, BOLD = /^\*\*([^*]{1,80})\*\*:?$/, STEP = /^( ?)(?:[-*+]|\d{1,3}[.)])\s+(?:\[([ xX])\]\s+)?(.+)$/
/** The rows of a plan, or null when something in it can't be shown as one, such as a table. */
export function planOf(text: string): PlanRow[] | null {
  const rows: PlanRow[] = [], add = (head: boolean, t: string, done = false): void => { rows.push({ id: `r${rows.length}`, head, text: t.replace(/\*\*(.+?)\*\*/g, '$1').trim(), done }) }
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (!line.trim() || /^ {0,3}([-*_])( *\1){2,}\s*$/.test(line)) continue
    if (/^\s*(\||```|~~~|\$\$)/.test(line)) return null
    const head = HEAD.exec(line) ?? BOLD.exec(line.trim()), step = STEP.exec(line)
    if (head) add(true, head[1]!)
    else if (step) add(false, step[3]!, /x/i.test(step[2] ?? ''))
    // What belongs to the step above, such as a list inside of it.
    else if (/^\s{2,}\S/.test(line) && rows.at(-1) && !rows.at(-1)!.head) rows.at(-1)!.text += `\n${line.trim().replace(/^[-*+]\s+/, '')}`
    else add(false, line)
  }
  return rows
}
export const planText = (rows: PlanRow[]): string => rows.map((r, i) => (r.head ? `${i ? '\n' : ''}## ${r.text}` : `- ${r.done ? '[x] ' : ''}${r.text.replaceAll('\n', '\n  ')}`)).join('\n')

/** A letter without a block: a greeting on a line of its own, and further down a farewell. */
function letterIn(lines: string[]): { from: number; to: number } | null {
  const hello = lines.findIndex((l) => { const t = clean(l); return HELLO.test(t) && /[,!:]$|^[^.?]{2,40}$/.test(t) && !/[.?]$/.test(t) })
  if (hello < 0) return null
  const bye = lines.findIndex((l, i) => i > hello + 1 && BYE.test(clean(l)))
  if (bye < 0 || lines.slice(hello + 1, bye).filter((l) => l.trim()).length < 1 || lines.slice(hello, bye).some((l) => FENCE.test(l) || /^#{1,5} /.test(l))) return null
  let to = bye + 1, from = hello
  const name = (l: string | undefined): boolean => !!l?.trim() && l.trim().length <= 60 && !/[.:?!]$/.test(l.trim()) && !/^(---|#|[-*+] |\d+\.)/.test(l.trim())
  while (to < bye + 5 && name(lines[to])) to++
  if (to === bye + 1 && !lines[to]?.trim() && name(lines[to + 1]) && !lines[to + 2]?.trim()) to += 2
  // The lines above it say who it is for and what it is about.
  for (let i = hello - 1; i >= 0 && i > hello - 6; i--) { if (!lines[i]!.trim()) continue; if (TO.test(lines[i]!) || SUBJECT.test(lines[i]!) || ANSWERS_LINE.test(lines[i]!)) from = i; else break }
  return { from, to }
}
const ASKED = /\b(plan|plans|planning|planned|itinerary|schedule|agenda|roadmap|road map|programme|timetable|to-?do|checklist|step by step|steps|zeitplan|reiseplan|planen|plane|planifie\w*|planning|programme|étapes|planifica\w*)\b/i
/** A plan without a block. Only where the user asked for one, and where it has at least three steps. */
function planIn(lines: string[]): { from: number; to: number } | null {
  const first = lines.findIndex((l) => HEAD.test(l) || BOLD.test(l.trim()) || STEP.test(l))
  if (first < 0) return null
  let to = lines.length
  const heads = lines.map((l, i) => (i >= first && (HEAD.test(l) || BOLD.test(l.trim())) ? i : -1)).filter((i) => i >= 0), last = heads.at(-1) ?? first, steps = lines.map((l, i) => (i >= last && STEP.test(l) ? i : -1)).filter((i) => i >= 0)
  // Words after the last step are said about the plan and don't belong to it.
  if (steps.length) { to = steps.at(-1)! + 1; while (to < lines.length && /^\s{2,}\S/.test(lines[to]!)) to++ }
  const rows = planOf(lines.slice(first, to).join('\n'))
  return rows && rows.filter((r) => !r.head).length >= 3 && rows.length <= 80 && rows.every((r) => r.text.length < 600) ? { from: first, to } : null
}

/** The line that links a letter to its mail, and not only words that look alike. */
function links(line: string): boolean {
  const answers = ANSWERS_LINE.exec(line.replace(/\r$/, ''))?.groups?.['is']
  return answers !== undefined && ANSWERS_WHICH.test(answers)
}

function fenceEnd(lines: string[], start: number, fence: string): number {
  let end = start + 1
  while (end < lines.length && !(lines[end]!.trim().startsWith(fence) && /^[`~]+$/.test(lines[end]!.trim()))) end++
  return end
}

/** The words as they were written, except for the line at the head of a letter that links it to its mail. Models write it above or below To. */
export function unmarked(text: string): string {
  const lines = text.split('\n'), keep: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const f = FENCE.exec(lines[i]!)
    keep.push(lines[i]!)
    if (!f) continue
    const end = fenceEnd(lines, i, f[1]!)
    let head = MAIL.test(f[2]!)
    for (const line of lines.slice(i + 1, end + 1)) {
      if (head && links(line)) continue
      const plain = line.trim()
      head = head && (!plain || TO.test(plain) || SUBJECT.test(plain))
      keep.push(line)
    }
    i = end
  }
  return keep.join('\n')
}

export function piecesIn(text: string, o: { /** What the user asked for. */ asked?: string; grows?: boolean } = {}): Piece[] {
  const out: Piece[] = [], lines = text.split('\n'), rest: string[] = []
  const words = (): void => {
    const all = rest.splice(0)
    if (!all.some((l) => l.trim())) return
    // While it is written nobody can know yet what it will be.
    const at = o.grows ? null : letterIn(all), plan = at || o.grows || !o.asked || !ASKED.test(o.asked) ? null : planIn(all), found = at ?? plan
    const put = (some: string[]): void => { const t = some.join('\n').replace(/^\s*\n/, '').replace(/\n\s*(---\s*)?$/, ''); if (t.trim() && t.trim() !== '---') out.push({ is: 'words', text: t }) }
    if (!found) return put(all)
    const mid = all.slice(found.from, found.to).join('\n')
    put(all.slice(0, found.from)); out.push(at ? { is: 'letter', letter: letterOf(mid), open: false } : { is: 'plan', rows: planOf(mid)!, open: false }); put(all.slice(found.to))
  }
  for (let i = 0; i < lines.length; i++) {
    const f = FENCE.exec(lines[i]!)
    if (!f) { rest.push(lines[i]!); continue }
    const end = fenceEnd(lines, i, f[1]!)
    const inner = lines.slice(i + 1, end).join('\n'), open = end >= lines.length && !!o.grows, rows = PLAN.test(f[2]!) ? planOf(inner) : null
    if (MAIL.test(f[2]!) && (inner.trim() || open)) { words(); out.push({ is: 'letter', letter: letterOf(inner), open }) }
    else if (rows && (rows.length || open)) { words(); out.push({ is: 'plan', rows, open }) }
    else rest.push(...lines.slice(i, end + 1))
    i = end
  }
  words()
  return out
}

/** The page of Google Mail where a new mail stands ready. It is not sent. An address that is too long isn't opened by Windows, so then the words travel by the clipboard. */
export function gmail(l: Letter): { url: string; whole: boolean } {
  const at = (text: string): string => `https://mail.google.com/mail/?${new URLSearchParams({ view: 'cm', fs: '1', ...(l.to ? { to: l.to } : {}), ...(l.subject ? { su: l.subject } : {}), ...(text ? { body: text } : {}) })}`, url = at(l.text)
  return url.length <= 1_900 ? { url, whole: true } : { url: at(''), whole: false }
}
