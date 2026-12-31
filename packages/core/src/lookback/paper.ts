import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { ACCENTS, accentOf, contrast, dayOf, type LookFact, type LookKind, type Lookback, type LookPage, type LookWish, type Theme } from '@app/shared'
import { bodyOf, escape, SHUT, type Inlay } from '../files/make/html.ts'
import { blocks } from '../files/make/markdown.ts'

export interface Paper extends LookPage { /** The same in Markdown, for Word. */ text: string }
type Picture = (fileId: string) => Inlay | null

const DAY = 86_400_000, ROWS = 14, NAMES = 12, PICTURES = 12
const at = (day: string): Date => new Date(`${day}T12:00:00`)
const say = (d: Date, o: Intl.DateTimeFormatOptions): string => d.toLocaleDateString('en-GB', o)
const many = (n: number, one: string, more: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`
const list = (all: string[]): string => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)!}`)
const same = (a: string, b: string): boolean => { const plain = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); return plain(a).startsWith(plain(b).slice(0, 40)) || plain(b).startsWith(plain(a).slice(0, 40)) }
/** The entry as one key, so the user can leave out exactly this one. */
export const keyOf = (kind: LookKind, f: LookFact): string => `${kind} ${f.at} ${f.title}`.slice(0, 260)

/** "22 to 28 December 2026" */
export function spanOf(from: string, to: string): string {
  const a = at(from), b = at(to), year = a.getFullYear() !== b.getFullYear(), month = year || a.getMonth() !== b.getMonth()
  if (from === to) return say(a, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(',', '')
  const next = new Date(b.getTime() + DAY)
  if (a.getDate() === 1 && next.getDate() === 1 && !month) return say(a, { month: 'long', year: 'numeric' })
  if (a.getDate() === 1 && next.getDate() === 1 && a.getMonth() === 0 && b.getMonth() === 11 && !year) return `${a.getFullYear()}`
  return `${say(a, { day: 'numeric', ...(month ? { month: 'long' } : {}), ...(year ? { year: 'numeric' } : {}) })} to ${say(b, { day: 'numeric', month: 'long', year: 'numeric' })}`
}

interface Line { key: string; title: string; more?: string; when: string; points?: string[] }
interface Part { name: string; note?: string; blocks: { name?: string; note?: string; lines: Line[]; rest?: string; files?: { key: string; name: string }[]; filesRest?: number }[]; pictures?: { key: string; at: string; name: string; is: Inlay }[] }

/** Everything the report says, in order. Whatever was left out is in no number either. */
function content(facts: Lookback, wish: LookWish, picture: Picture): { lead: string; bars: { name: string; full: string; n: number }[]; parts: Part[]; each: string } {
  const kinds = new Set(wish.kinds), out = new Set(wish.without ?? []), group = (k: LookKind): LookFact[] => (kinds.has(k) ? facts.groups.find((g) => g.kind === k)?.entries ?? [] : [])
  const of = (k: LookKind): LookFact[] => group(k).filter((f) => !out.has(keyOf(k, f))), gone = (k: LookKind): number => group(k).length - of(k).length
  const total = (k: LookKind): number => (kinds.has(k) ? (facts.groups.find((g) => g.kind === k)?.entries.length ?? 0) + (facts.groups.find((g) => g.kind === k)?.more ?? 0) - gone(k) : 0)
  const long = Date.parse(facts.to) - Date.parse(facts.from) > 330 * DAY
  const when = (iso: string): string => (facts.from === facts.to ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : say(new Date(iso), { weekday: 'short', day: 'numeric', month: 'short', ...(long ? { year: 'numeric' } : {}) }))
  const line = (k: LookKind, f: LookFact, more?: string): Line => ({ key: keyOf(k, f), title: f.title, when: when(f.at), ...(more ? { more } : {}), ...(f.points?.length ? { points: f.points } : {}) })
  const cut = (all: Line[], most: number, extra = 0): { lines: Line[]; rest?: string } => { const n = all.length - most + extra; return all.length > most || extra ? { lines: all.slice(0, most), rest: `and ${n.toLocaleString('en-US')} more` } : { lines: all } }
  const over = (k: LookKind): number => (kinds.has(k) ? facts.groups.find((g) => g.kind === k)?.more ?? 0 : 0)
  const parts: Part[] = []

  const followed = of('followed'), ended = followed.filter((f) => f.text === 'Finished'), moved = followed.filter((f) => f.text !== 'Finished')
  if (ended.length) parts.push({ name: 'Finished', blocks: [cut(ended.map((f) => line('followed', f)), 60)] })
  if (moved.length) parts.push({ name: 'Moved on', blocks: [cut(moved.map((f) => line('followed', f, f.points?.length ? undefined : `${many(f.numbers?.points ?? 0, 'point', 'points')} done`)), 60)] })

  const nameOf = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder
  const chats = of('chats'), files = of('files'), commits = of('commits'), folders = [...new Set([...commits, ...files, ...chats].flatMap((f) => f.folder ?? []))]
  if (folders.length) parts.push({
    name: folders.length === 1 ? 'Project' : 'Projects',
    blocks: folders.map((folder) => {
      const c = commits.filter((f) => f.folder === folder), made = files.filter((f) => f.folder === folder), talks = chats.filter((f) => f.folder === folder)
      const steps = c.length ? c.map((f) => line('commits', f)) : talks.map((f) => line('chats', f)), names = [...new Map(made.map((f) => [f.title, { key: keyOf('files', f), name: f.title }])).values()]
      const note = list([...(c.length ? [`${many(c.length, 'change', 'changes')} saved`] : []), ...(made.length ? [many(made.length, 'file', 'files')] : []), ...(talks.length ? [many(talks.length, 'chat', 'chats')] : [])])
      return { name: nameOf(folder), note, ...cut(steps, ROWS), ...(names.length ? { files: names.slice(0, NAMES), filesRest: Math.max(0, names.length - NAMES) } : {}) }
    }).sort((a, b) => b.lines.length - a.lines.length),
  })
  const talks = chats.filter((f) => !f.folder)
  if (talks.length) parts.push({ name: 'Questions and texts', note: many(talks.length + over('chats'), 'chat', 'chats'), blocks: [cut(talks.map((f) => line('chats', f, f.text && !same(f.text, f.title) ? f.text : undefined)), 40, over('chats'))] })
  const loose = files.filter((f) => !f.folder)
  if (loose.length) parts.push({ name: 'Files', blocks: [cut(loose.map((f) => line('files', f, f.text)), 40, over('files'))] })
  const research = of('research')
  if (research.length) parts.push({ name: 'Research', blocks: [cut(research.map((f) => line('research', f)), 40, over('research'))] })
  const dates = of('dates')
  if (dates.length) parts.push({ name: 'Appointments', blocks: [cut(dates.map((f) => { const l = line('dates', f), time = new Date(f.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); return facts.from === facts.to || time === '00:00' ? l : { ...l, when: `${l.when}, ${time}` } }), 60, over('dates'))] })
  const notes = of('notes')
  if (notes.length) parts.push({ name: 'Notes', blocks: [cut(notes.map((f) => line('notes', f)), 40, over('notes'))] })
  const shown = of('pictures').flatMap((f) => { const is = f.fileId ? picture(f.fileId) : null; return is ? [{ key: keyOf('pictures', f), at: when(f.at), name: f.text ?? f.title, is }] : [] })
  if (total('pictures')) parts.push({ name: 'Pictures', note: total('pictures') > Math.min(shown.length, PICTURES) ? `${Math.min(shown.length, PICTURES)} of ${total('pictures')}` : undefined, blocks: [], pictures: shown.slice(0, PICTURES) } as Part)
  // A job that runs every morning is one line, not thirty.
  const jobs = new Map<string, LookFact[]>()
  for (const f of of('jobs')) jobs.set(f.title, [...jobs.get(f.title) ?? [], f])
  if (jobs.size) parts.push({ name: 'Done by bots', blocks: [cut([...jobs.values()].map((all) => {
    const l = line('jobs', all.at(-1)!), bad = all.filter((f) => f.text === 'Failed').length
    return all.length === 1 ? { ...l, ...(bad ? { more: 'It failed' } : {}) } : { ...l, when: '', more: `${all.length} times, the last on ${l.when}${bad ? `. ${bad === all.length ? 'It failed every time' : `${bad} failed`}` : ''}` }
  }), 30)] })
  const models = of('models')
  if (models.length) parts.push({ name: 'The AI', blocks: [{ lines: models.map((f) => ({ key: keyOf('models', f), title: f.title, when: '', more: `${many(f.numbers?.tokens ?? 0, 'token', 'tokens')}, ${worked(f.numbers?.seconds ?? 0)} of work` })) }] })

  // What counts most, in one sentence. Chats, notes and pictures are only named when there is little else.
  const n = total, projects = new Set(commits.map((f) => f.folder)).size, said = [
    ...(ended.length ? [`${many(ended.length, 'thing', 'things')} finished`] : []), ...(moved.length ? [`${ended.length ? `${moved.length} more` : many(moved.length, 'thing', 'things')} moved on`] : []),
    ...(n('commits') ? [`${many(n('commits'), 'change', 'changes')} saved in ${projects === 1 ? 'one project' : `${projects} projects`}`] : []), ...(n('files') ? [`${many(n('files'), 'file', 'files')} made or changed`] : []),
    ...(n('research') ? [many(n('research'), 'research report', 'research reports')] : []), ...(n('dates') ? [many(n('dates'), 'appointment', 'appointments')] : []),
  ]
  for (const [k, one, more] of [['chats', 'chat', 'chats'], ['notes', 'note', 'notes'], ['pictures', 'picture', 'pictures']] as const) if (said.length < 4 && n(k)) said.push(many(n(k), one, more))
  const lead = said.length ? `${list(said).replace(/^./, (c) => c.toUpperCase())}.` : 'Nothing was written down in these days.'

  // One bar for each day, week or month: whatever stays readable.
  const count = new Map<string, number>()
  for (const [day, by] of Object.entries(facts.days)) count.set(day, Object.entries(by).reduce((s, [k, v]) => (kinds.has(k as LookKind) && k !== 'models' ? s + v : s), 0))
  for (const k of kinds) if (k !== 'models') for (const f of group(k)) if (out.has(keyOf(k, f))) { const day = dayOf(new Date(f.at)); if (count.has(day)) count.set(day, count.get(day)! - 1) }
  const days = [...count].sort(([a], [b]) => (a < b ? -1 : 1)), how = days.length <= 31 ? 'day' : days.length <= 200 ? 'week' : 'month', bars = new Map<string, { name: string; full: string; n: number }>()
  for (const [day, k] of days) {
    const d = at(day), monday = new Date(d.getTime() - ((d.getDay() + 6) % 7) * DAY), key = how === 'day' ? day : how === 'week' ? dayOf(monday) : day.slice(0, 7), had = bars.get(key)
    if (had) had.n += k
    else bars.set(key, { n: k, name: how === 'month' ? say(d, { month: 'short' }) : how === 'week' ? say(monday, { day: 'numeric', month: 'short' }) : days.length <= 7 ? say(d, { weekday: 'short' }) : `${d.getDate()}`, full: how === 'day' ? say(d, { weekday: 'long', day: 'numeric', month: 'long' }) : how === 'week' ? `Week of ${say(monday, { day: 'numeric', month: 'long' })}` : say(d, { month: 'long', year: 'numeric' }) })
  }
  return { lead, bars: [...bars.values()], parts, each: how }
}
const worked = (s: number): string => (s < 90 ? `${s} seconds` : s < 5_400 ? `${Math.round(s / 60)} minutes` : `${(s / 3_600).toFixed(1).replace(/\.0$/, '')} hours`)

/** Bars that stand on one line. The height is the number, and the number stands above it as long as there is room. */
function chart(bars: { name: string; full: string; n: number }[], each: string): string {
  if (bars.filter((b) => b.n > 0).length < 2) return ''
  const W = 700, H = 118, high = Math.max(...bars.map((b) => b.n)), step = W / bars.length, w = Math.min(46, step * 0.62), top = 20, tall = H - top - 22, wide = step >= 21
  const every = Math.ceil(30 / step), first = bars.findIndex((b) => b.n === high)
  return `<figure class="days"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escape(bars.map((b) => `${b.full}: ${b.n}`).join(', '))}">${bars.map((b, i) => {
    const x = i * step + (step - w) / 2, h = b.n ? Math.max(2, (b.n / high) * tall) : 0, y = top + tall - h, mid = (x + w / 2).toFixed(1), r = Math.min(3, h, w / 2)
    return `${b.n ? `<path class="bar" d="M${x.toFixed(1)} ${(top + tall).toFixed(1)}V${(y + r).toFixed(1)}q0-${r} ${r}-${r}h${(w - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}V${(top + tall).toFixed(1)}z"/>${wide || i === first ? `<text class="n" x="${mid}" y="${(y - 6).toFixed(1)}">${b.n}</text>` : ''}` : ''}${i % every === 0 ? `<text x="${mid}" y="${H - 5}">${escape(b.name)}</text>` : ''}`
  }).join('')}<line x1="0" x2="${W}" y1="${top + tall + 0.5}" y2="${top + tall + 0.5}"/></svg><figcaption>Everything below, counted for each ${each}</figcaption></figure>`
}

/** Each line somebody wrote stays a line of its own. Lists stay lists. */
const apart = (t: string): string => t.replace(/([^\n])\r?\n(?!\s*(\n|[-*]\s|\d+\.\s))/g, '$1\n\n')
/** Numbers in the words of a model that no fact has. Small ones are written as words often enough, so they count too. */
export function strangeNumbers(words: string, facts: string): string[] {
  const of = (t: string): string[] => (t.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/[.,](?=\d{3}\b)/g, '')), known = new Set(of(facts))
  return [...new Set(of(words).filter((n) => !known.has(n)))]
}

function html(facts: Lookback, wish: LookWish, picture: Picture, made: Date): { title: string; body: string } {
  const { lead, bars, parts, each } = content(facts, wish, picture), span = spanOf(facts.from, facts.to), title = wish.title?.trim() || span, words = wish.words?.trim()
  const row = (l: Line): string => `<li data-key="${escape(l.key)}"><b>${escape(l.title)}</b><time>${escape(l.when)}</time>${l.more ? `<p>${escape(l.more)}</p>` : ''}${l.points?.length ? `<ul class="points">${l.points.map((p) => `<li>${escape(p)}</li>`).join('')}</ul>` : ''}</li>`
  const section = (p: Part): string => `<section><header><h2>${escape(p.name)}</h2>${p.note ? `<p>${escape(p.note)}</p>` : ''}</header>${p.blocks.map((b) => `<div class="block">${b.name ? `<h3>${escape(b.name)}</h3><p class="note">${escape(b.note ?? '')}</p>` : ''}${b.lines.length ? `<ul class="lines">${b.lines.map(row).join('')}</ul>` : ''}${b.rest ? `<p class="rest">${escape(b.rest)}</p>` : ''}${b.files ? `<p class="files">${b.files.map((f) => `<span data-key="${escape(f.key)}">${escape(f.name)}</span>`).join(', ')}${b.filesRest ? ` and ${b.filesRest} more` : ''}</p>` : ''}</div>`).join('')}${p.pictures?.length ? `<div class="pictures">${p.pictures.map((x) => `<figure data-key="${escape(x.key)}"><img alt="${escape(x.name)}" src="data:${x.is.type};base64,${x.is.data.toString('base64')}"></figure>`).join('')}</div>` : ''}</section>`
  const foot = [`Counted from what is on this computer, ${say(made, { day: 'numeric', month: 'long', year: 'numeric' })} at ${made.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`, ...facts.problems]
  return { title, body: `<header class="top"><h1>${escape(title)}</h1>${title === span ? '' : `<p>${escape(span)}</p>`}</header>${words ? `<div class="own">${bodyOf(blocks(apart(words)), () => null)}</div>` : ''}<p class="lead">${escape(lead)}</p>${chart(bars, each)}${parts.map(section).join('')}<footer>${foot.map((f) => `<p>${escape(f)}</p>`).join('')}</footer>` }
}
function markdown(facts: Lookback, wish: LookWish, made: Date): string {
  const { lead, parts } = content(facts, wish, () => null), span = spanOf(facts.from, facts.to), title = wish.title?.trim() || span, plain = (t: string): string => t.replace(/([\\`*_[\]<>#|])/g, '\\$1')
  return [`# ${plain(title)}`, ...(title === span ? [] : [span]), ...(wish.words?.trim() ? [apart(wish.words.trim())] : []), lead, ...parts.filter((p) => p.blocks.length).flatMap((p) => [`## ${p.name}`, ...p.blocks.flatMap((b) => [
    ...(b.name ? [`### ${plain(b.name)}`, ...(b.note ? [b.note] : [])] : []),
    ...(b.lines.length ? [b.lines.map((l) => `- **${plain(l.title)}**${l.when ? `, ${l.when}` : ''}${l.more ? `. ${plain(l.more)}` : ''}${(l.points ?? []).map((x) => `\n  - ${plain(x)}`).join('')}`).join('\n')] : []),
    ...(b.rest ? [`${b.rest}`] : []), ...(b.files ? [`Files: ${b.files.map((f) => plain(f.name)).join(', ')}${b.filesRest ? ` and ${b.filesRest} more` : ''}`] : []),
  ])]), `*Counted from what is on this computer, ${say(made, { day: 'numeric', month: 'long', year: 'numeric' })}.*`, ...facts.problems].join('\n\n')
}

/** The name of each part stands in a column of its own at the left, what belongs to it at the right. Nothing has a frame. */
const LOOK = `.paper{--ink:#16181b;--soft:#5d636b;--line:#dfe2e6;font:400 10pt/1.5 "Inter Variable",Inter,"Segoe UI",system-ui,sans-serif;color:var(--ink);background:#fff;overflow-wrap:break-word;text-align:left}
.paper *{box-sizing:border-box}.paper h1,.paper h2,.paper h3,.paper p,.paper ul,.paper figure{margin:0;padding:0}.paper h1,.paper h2,.paper h3,.paper .lead{font-family:"Outfit Variable",Outfit,"Segoe UI",system-ui,sans-serif}
.paper .top h1{font-size:30pt;line-height:1.1;font-weight:600;letter-spacing:-.015em;text-wrap:balance}.paper .top p{margin-top:5pt;font-size:12pt;color:var(--soft)}
.paper .own{margin-top:16pt;font-size:11pt;max-width:135mm}.paper .own>*+*{margin-top:6pt}.paper .own ul,.paper .own ol{padding-left:14pt}
.paper .lead{margin-top:16pt;font-size:14.5pt;line-height:1.4;max-width:150mm;text-wrap:pretty}
.paper .days{margin-top:18pt}.paper .days svg{display:block;width:100%;height:auto}.paper .days .bar{fill:var(--accent)}.paper .days line{stroke:var(--line)}.paper .days text{font:400 11px "Inter Variable",Inter,"Segoe UI",sans-serif;fill:var(--soft);text-anchor:middle}.paper .days .n{fill:var(--ink);font-weight:600}.paper .days figcaption{margin-top:4pt;font-size:8.5pt;color:var(--soft)}
.paper section{position:relative;margin-top:24pt;padding-left:44mm;min-height:26pt}.paper section>header{position:absolute;left:0;top:0;width:39mm}.paper h2{font-size:12.5pt;line-height:1.25;font-weight:600;color:var(--deep);text-wrap:balance}.paper section>header p{margin-top:2pt;font-size:8.5pt;color:var(--soft)}
.paper .block+.block{margin-top:14pt}.paper h3{font-size:12pt;line-height:1.3;font-weight:600;break-after:avoid}.paper .note{margin:1pt 0 6pt;font-size:9pt;color:var(--soft);break-after:avoid}
.paper .lines{list-style:none}.paper .lines>li{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:14pt;break-inside:avoid}.paper .lines>li+li{margin-top:6.5pt}.paper .lines b{font-weight:560}.paper time{font-size:8.5pt;line-height:15pt;color:var(--soft);font-variant-numeric:tabular-nums;white-space:nowrap}
.paper .lines>li>p,.paper .points{grid-column:1/-1;max-width:112mm;font-size:9pt;color:var(--soft)}.paper .points{list-style:none;margin-top:2pt}.paper .points li{padding-left:12pt;position:relative;margin-top:1.5pt}.paper .points li::before{content:"";position:absolute;left:1pt;top:3.4pt;width:6pt;height:3pt;border:solid var(--accent);border-width:0 0 1.3pt 1.3pt;transform:rotate(-45deg)}
.paper .rest{margin-top:5pt;font-size:9pt;color:var(--soft)}.paper .files{margin-top:7pt;font-size:9pt;color:var(--soft);max-width:118mm}
.paper .pictures{display:grid;grid-template-columns:repeat(3,1fr);gap:6pt}.paper .pictures figure{break-inside:avoid}.paper .pictures img{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:4pt}
.paper footer{margin-top:28pt;font-size:8pt;color:var(--soft);break-inside:avoid}`

const colours = (theme: Pick<Theme, 'accent'>): string => { const a = accentOf(theme.accent); return `.paper{--accent:${contrast(a.area, '#ffffff') >= 3 ? a.area : ACCENTS.crimson.area};--deep:${a.deep}}` }
let kept: string | undefined
/** The letters of the app go into the paper, so it looks the same wherever it is opened. Without them the letters of the computer are used. */
function letters(): string {
  if (kept !== undefined) return kept
  try {
    const at = createRequire(import.meta.url), face = (name: string, file: string, range: string): string => `@font-face{font-family:"${name}";font-weight:100 900;src:url(data:font/woff2;base64,${readFileSync(at.resolve(file)).toString('base64')}) format("woff2");unicode-range:${range}}`
    const latin = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212', wide = 'U+0100-0130,U+0132-0151,U+0154-02BA,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20AB,U+20AD-20C0'
    kept = ['inter', 'outfit'].map((f) => { const name = f === 'inter' ? 'Inter Variable' : 'Outfit Variable'; return face(name, `@fontsource-variable/${f}/files/${f}-latin-wght-normal.woff2`, latin) + face(name, `@fontsource-variable/${f}/files/${f}-latin-ext-wght-normal.woff2`, wide) }).join('')
  } catch { kept = '' }
  return kept
}

/** What the window shows, and the same in words. No model writes any of it. */
export function lookPage(facts: Lookback, wish: LookWish, o: { theme: Pick<Theme, 'accent'>; picture: Picture; now: Date }): Paper {
  const { title, body } = html(facts, wish, o.picture, o.now)
  return { title, style: colours(o.theme) + LOOK, body, has: facts.groups.map((g) => ({ kind: g.kind, n: g.entries.length + g.more })), text: markdown(facts, wish, o.now) }
}
/** A whole page for the printer. */
export const printed = (p: LookPage): string => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8">${SHUT}<title>${escape(p.title)}</title><style>${letters()}${p.style}body{margin:0}</style></head><body><main class="paper">${p.body}</main></body></html>\n`
/** Reports belong to no chat. Their files stand under this name until they are cleared away. */
export const REPORT = 'report'
