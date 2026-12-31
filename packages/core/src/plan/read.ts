import type { PlanCheck, PlanRead, PlanTask } from '@app/shared'

// Whoever writes a plan decides how long its lines are, and the service stands still while it reads. So no pattern here may look at the rest of a line from each of its letters: what is between two signs has a longest length.

/** One line, and what it is. */
interface Line { raw: string; /** Code, a comment or the block with settings at the top. No task ever stands there. */ dead: boolean; indent: number; /** A list item: where its words begin, whether it has a number, and its box. */ item: { inner: number; number: number | null; box: ' ' | 'x' | null; words: string } | null; heading: { level: number; words: string } | null }
interface Found { line: number; end: number; title: string; box: boolean; done: boolean; label: number | null; inner: number }

const ITEM = /^([ \t]*)([-+*]|(\d{1,9})[.)])([ \t]+)(?:\[([ xX])\](?=[ \t]|$)[ \t]*)?(.*)$/s
const wide = (space: string): number => { let n = 0; for (const c of space) n = c === '\t' ? (Math.floor(n / 4) + 1) * 4 : n + 1; return n }

/** The words of a heading without the signs that close it: "Tasks ##", but not "Learn C#". */
function open(words: string): string { const t = words.trimEnd(); let end = t.length; while (t[end - 1] === '#') end--; return end < t.length && (end === 0 || /\s/.test(t[end - 1]!)) ? t.slice(0, end).trimEnd() : t }
function linesOf(text: string): Line[] {
  const all = text.split(/\r\n|\n|\r/), out: Line[] = []
  let fence: { mark: string; size: number } | null = null, comment = false, head = /^---\s*$/.test(all[0] ?? '') && all.slice(1, 200).some((l) => /^(---|\.\.\.)\s*$/.test(l))
  for (const [i, raw] of all.entries()) {
    const line: Line = { raw, dead: true, indent: wide(/^[ \t]*/.exec(raw)![0]), item: null, heading: null }
    out.push(line)
    if (head) { if (i > 0 && /^(---|\.\.\.)\s*$/.test(raw)) head = false; continue }
    const f = /^[ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,})(.*)$/s.exec(raw)
    if (fence) { if (f && /^[ \t]*[`~]/.test(raw) && f[1]![0] === fence.mark && f[1]!.length >= fence.size && !f[2]!.trim()) fence = null; continue }
    if (comment) { if (raw.includes('-->')) comment = false; continue }
    if (f && !(f[1]![0] === '`' && f[2]!.includes('`'))) { fence = { mark: f[1]![0]!, size: f[1]!.length }; continue }
    if (/^[ \t]*<!--/.test(raw)) { comment = !raw.includes('-->'); continue }
    line.dead = false
    const h = /^ {0,3}(#{1,6})[ \t]+(.*)$/s.exec(raw), m = h ? null : ITEM.exec(raw)
    if (h) line.heading = { level: h[1]!.length, words: open(h[2]!) }
    else if (m) line.item = { inner: line.indent + m[2]!.length + Math.min(4, wide(m[4]!)), number: m[3] ? Number(m[3]) : null, box: m[5] === undefined ? null : m[5] === ' ' ? ' ' : 'x', words: m[6]! }
  }
  return out
}

/** Words without the signs that only make them look different. */
const plain = (t: string): string => t.replace(/!?\[([^\]]{0,500})\]\([^)]{0,1000}\)/g, '$1').replace(/(\*\*|__|~~)(?=\S)(.{1,500}?)(?<=\S)\1/g, '$2').replace(/`([^`]*)`/g, '$1').replace(/\s+/g, ' ').trim()
const struck = (t: string): boolean => /^~~.+~~\s*$/.test(t.trim()) || /^(\u2705|\u2611\ufe0f?|\u2714\ufe0f?)/u.test(t.trim()) || /\((done|erledigt|fertig)\)\s*$/i.test(t)
const STEP = /^\W*(?:(?:step|task|phase|part|milestone|schritt|aufgabe|teil|\u00e9tape|paso)\s*#?(\d{1,4}|[a-z])\b|(\d{1,4})[.):](?=\s))/iu
const TODO = /\b(tasks?|steps?|to-?dos?|plan|checklist|work|aufgaben|schritte|ablauf|t\u00e2ches|\u00e9tapes|tareas|pasos)\b/iu

/** The last line that belongs to a list item: everything further in, and empty lines between. */
function endOf(all: Line[], from: number, inner: number, indent: number): number {
  let end = from, gap = false
  for (let i = from + 1; i < all.length; i++) {
    const l = all[i]!
    if (!l.raw.trim()) { gap = true; continue }
    // Right after the item, words at the start of a line still belong to it.
    if (l.indent > indent && (l.indent >= Math.min(inner, indent + 2)) || (!gap && !l.item && !l.heading && !l.dead)) { end = i; gap = false; continue }
    // Code that was begun inside goes on, however it is set.
    if (l.dead && all[i - 1]!.dead && end === i - 1) { end = i; continue }
    break
  }
  return end
}

function boxes(all: Line[]): Found[] {
  const out: Found[] = []
  for (let i = 0; i < all.length; i++) {
    const { item, indent, dead } = all[i]!
    if (dead || !item?.box) continue
    const end = endOf(all, i, item.inner, indent)
    out.push({ line: i, end, title: item.words, box: true, done: item.box === 'x', label: item.number, inner: item.inner })
    // Boxes further in are steps of this task, not tasks of their own.
    i = end
  }
  return out
}
function headings(all: Line[]): Found[] {
  const levels = new Map<number, number>()
  for (const l of all) if (l.heading && STEP.test(l.heading.words)) levels.set(l.heading.level, (levels.get(l.heading.level) ?? 0) + 1)
  // The deepest level with several of them: "Phase 1" may hold "Task 1.1" and so on.
  const level = Math.max(0, ...[...levels].filter(([, n]) => n > 1).map(([l]) => l))
  if (!level) return []
  return all.flatMap((l, i): Found[] => {
    const m = l.heading?.level === level ? STEP.exec(l.heading.words) : null
    if (!m) return []
    let end = i
    for (let k = i + 1; k < all.length && !(all[k]!.heading && all[k]!.heading!.level <= level); k++) if (all[k]!.raw.trim()) end = k
    const said = l.heading!.words, label = Number(m[1] ?? m[2])
    return [{ line: i, end, title: said.slice(m[0].length).replace(/^[\s:.)\u2013\u2014-]+/u, '') || said, box: false, done: struck(said), label: Number.isInteger(label) ? label : null, inner: 0 }]
  })
}
function items(all: Line[], want: (l: Line, under: string) => boolean): Found[] {
  const out: Found[] = []
  let under = ''
  for (let i = 0; i < all.length; i++) {
    const l = all[i]!
    if (l.heading) { under = l.heading.words; continue }
    if (l.dead || !l.item) continue
    const end = endOf(all, i, l.item.inner, l.indent)
    if (want(l, under)) out.push({ line: i, end, title: l.item.words, box: false, done: struck(l.item.words), label: l.item.number, inner: l.item.inner })
    i = end
  }
  return out
}

const FIELDS: [keyof PlanTask['at'], RegExp][] = [
  ['files', /^(files?|paths?|dateien?|fichiers?|archivos?)$/i], ['check', /^(checks?|verify|verification|how to (?:check|verify)(?: it)?|tests?|acceptance|pr\u00fcfung|pr\u00fcfen|kontrolle|v\u00e9rification)$/iu],
  ['after', /^(after|needs|depends on|dependencies|blocked by|requires|nach|braucht|h\u00e4ngt ab von)$/iu], ['who', /^(who|model|by|wer|modell)$/i],
]
const RUNNER = /^(?:\.{1,2}\/|\$ )?(?:npm|npx|pnpm|yarn|bun|deno|node|python3?|py|pytest|uv|tox|ruff|mypy|cargo|go|make|cmake|ctest|dotnet|mvn|gradlew?|java|ruby|bundle|rspec|php|composer|tsc|vitest|jest|eslint|bash|sh|pwsh|git|curl|docker)\b/
/** Words that name a file: with an ending, or with a folder in front. */
const isPath = (t: string): boolean => /^[^\s`<>|"']{1,300}$/.test(t) && !/^[a-z][a-z+.-]*:\/\//i.test(t) && (/[\w)\]*]\.[a-z][a-z0-9]{0,9}$/i.test(t) || /^[\w.@-]+\/[\w./@*-]*$/.test(t)) && !/^\w+\.\w+\(?\)$/.test(t)
/** It only names a file. A script with ./ in front is run, not named. */
const mere = (t: string): boolean => isPath(t) && !RUNNER.test(t) && !/^\.{1,2}[\\/].*\.(sh|cmd|bat|ps1)$/i.test(t)
/** Without what stands in brackets at its end. */
const bare = (t: string): string => { const at = t.indexOf('('); return at >= 0 && t.endsWith(')') ? t.slice(0, at).trimEnd() : t }
const ticks = (t: string): string[] => [...t.matchAll(/`([^`]+)`/g)].map((m) => m[1]!.trim())

export function checkOf(said: string, code: string | null): PlanCheck | null {
  if (code?.trim()) return { kind: 'command', text: code.trim() }
  const t = said.trim()
  if (!t || /^(none|nothing|no|-|keine?)\.?$/i.test(t)) return null
  // The name of a file is where the test stands, not how to run it.
  const whole = /^`([^`]+)`\.?$/.exec(t)?.[1], command = whole !== undefined ? (mere(whole) ? undefined : whole) : ticks(t).find((q) => RUNNER.test(q))
  if (command) return { kind: 'command', text: command.replace(/^\$ /, '').trim() }
  return RUNNER.test(t) && !/[.!?]$/.test(t) && t.length < 200 && !/\s(should|must|and see|shows?|passes|soll|muss|zeigt)\b/i.test(t) ? { kind: 'command', text: t.replace(/^\$ /, '') } : { kind: 'seen', text: plain(t) }
}

/** The files a line names. */
export function filesIn(said: string): string[] { const q = ticks(said); return (q.length ? q : said.split(/[,;]|\s(?:and|und)\s/).map((x) => bare(plain(x)))).filter(isPath) }

/** Such as "Test: `test/a.test.ts`": it says where the test stands, not how to run it. */
export const filesOnly = (said: string): boolean => { const all = said.split(/[,;]|\s(?:and|und)\s/).map((x) => bare(plain(x))).filter(Boolean); return all.length > 0 && all.every(mere) }
/** So many lines of a task are looked through for a command. */
const CHECKS = 20
/** What stands in a task below its title. */
function insides(all: Line[], f: Found): Pick<PlanTask, 'files' | 'check' | 'who' | 'text' | 'at'> & { needs: string } {
  const own = all.slice(f.line + 1, f.end + 1), at: PlanTask['at'] = {}, said: Partial<Record<keyof PlanTask['at'], string>> = {}, files: string[] = []
  let code: string | null = null, checks = 0
  for (let i = 0; i < own.length; i++) {
    const l = own[i]!
    if (l.dead) continue
    const words = l.item?.words ?? l.raw.trim(), m = /^(?:\*\*|__|_|\*)?([\p{L} ]{2,24}?)(?:\*\*|__|_|\*)?\s*:(?:\*\*|__|_|\*)?\s*(.*)$/su.exec(words), field = m && FIELDS.find(([, r]) => r.test(m[1]!.trim()))?.[0]
    // A task may have several lines that sound like a check. The first one that is a command wins.
    if (!m || !field || (field === 'check' ? ++checks > CHECKS || (at.check !== undefined && checkOf(said.check ?? '', code)?.kind === 'command') : at[field] !== undefined)) continue
    let value = m[2]!.trim(), block: string | null = null
    // The value can stand below: as a list, or as code.
    if (!value) {
      const more: string[] = []
      let k = i + 1
      while (k < own.length && !own[k]!.raw.trim()) k++
      if (field === 'check' && own[k]?.dead && /^[ \t]*(`{3,}|~{3,})/.test(own[k]!.raw)) { const body: string[] = []; for (let c = k + 1; c < own.length && own[c]!.dead && !/^[ \t]*(`{3,}|~{3,})[ \t]*$/.test(own[c]!.raw); c++) body.push(own[c]!.raw.trim()); block = body.filter(Boolean).join('\n') }
      else for (; k < own.length && own[k]!.item && !own[k]!.dead && (own[k]!.indent > l.indent || !l.item); k++) more.push(own[k]!.item!.words)
      value = more.join(field === 'files' || field === 'after' ? ', ' : ' ')
    }
    if (field === 'check') {
      if (!block && value && filesOnly(value)) continue
      if (at.check !== undefined && checkOf(value, block)?.kind !== 'command') continue
      code = block
    }
    at[field] = f.line + 2 + i
    said[field] = value
  }
  if (said.files !== undefined) files.push(...filesIn(said.files))
  else for (const t of [f.title, ...own.filter((l) => !l.dead).map((l) => l.raw)].flatMap(ticks)) if (isPath(t) && !RUNNER.test(t)) files.push(t)
  const least = own.reduce((n, l) => (l.raw.trim() ? Math.min(n, l.indent) : n), Infinity)
  const text = own.map((l) => l.raw.replace(/^[ \t]*/, (s) => ' '.repeat(Math.max(0, wide(s) - (Number.isFinite(least) ? least : 0))))).join('\n').trim()
  const who = /\b(strong|stark\w*|large|gro\u00df\w*)\b/iu.test(said.who ?? '') ? 'strong' : /\b(light|leicht\w*|small|klein\w*)\b/i.test(said.who ?? '') ? 'light' : null
  return { files: [...new Set(files.map((x) => x.replace(/^\.\//, '').replaceAll('\\', '/')))], check: checkOf(said.check ?? '', code), who, text, at, needs: said.after ?? '' }
}

/**
 * Reads the tasks out of any Markdown a person or a model wrote. It takes the clearest signs there are: boxes, else headings such as "Step 3", else a numbered list,
 * else the points of a list that is one of tasks. It only reads, so what it doesn't understand is never lost.
 */
export function readTasks(text: string): PlanRead {
  const all = linesOf(text.replace(/^\ufeff/, '')), title = plain(all.find((l) => l.heading)?.heading?.words ?? '')
  let found = boxes(all)
  if (!found.length) found = headings(all)
  if (!found.length) { const n = items(all, (l) => l.item!.number !== null); if (n.length > 1) found = n }
  if (!found.length) { const only = !all.some((l) => !l.dead && !l.item && !l.heading && l.raw.trim() && l.indent < 2); found = items(all, (_, under) => only || TODO.test(under)) }
  let part = '', from = 0
  const read = found.map((f, i) => {
    for (; from < f.line; from++) if (all[from]!.heading) part = plain(all[from]!.heading!.words)
    return { f, inner: insides(all, f), n: i + 1, part }
  })
  const names = read.map((r) => ({ n: r.n, label: r.f.label, title: plain(r.f.title).toLowerCase() })), numbered = new Set(names.map((t) => t.label)).size === names.length && names.every((t) => t.label !== null), first = all.find((l) => l.heading)
  const tasks = read.map(({ f, inner: { needs, ...inner }, n, part: under }): PlanTask => ({ n, title: plain(f.title) || 'Without a name', done: f.done, box: f.box, line: f.line + 1, end: f.end + 1, part: under, ...inner, after: afterOf(needs, n, names, numbered) }))
  return { title, intro: all.slice(0, found[0]?.line ?? all.length).filter((l) => l !== first).map((l) => l.raw).join('\n').trim(), tasks }
}
/** "1, 3", "Task 2" or the beginning of a title. A task never waits for itself, and a name nobody has is left out. */
function afterOf(needs: string, own: number, all: { n: number; label: number | null; title: string }[], numbered: boolean): number[] {
  const out = new Set<number>()
  for (const piece of needs.split(/[,;]|\s(?:and|und)\s/).map((p) => plain(p).toLowerCase()).filter(Boolean)) {
    const range = /^(?:\D{0,12}\s)?#?(\d{1,4})(?:\s*(?:-|\u2013|to|bis)\s*(\d{1,4}))?\.?$/u.exec(piece)
    if (range) { const a = Number(range[1]), b = Math.min(Number(range[2] ?? a), a + 1_000); for (const t of all) { const is = numbered ? t.label! : t.n; if (is >= a && is <= b) out.add(t.n) } } else if (piece.length > 3) { const t = all.find((x) => x.title.startsWith(piece)); if (t) out.add(t.n) }
  }
  out.delete(own)
  return [...out].sort((a, b) => a - b)
}
