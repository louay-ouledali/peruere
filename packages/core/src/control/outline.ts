/** One thing in a page or a window, the same for both. */
export interface Item {
  /** A number that stays with the thing as long as it is there. Only things that can be used have one. */
  n: number | null
  /** What it is, in one plain word: button, link, field, text. */
  kind: string
  name: string
  value?: string
  /** Such as on, off, open, closed, chosen, greyed out. */
  states?: string[]
  /** Part of a line of text, so it doesn't start a new one. */
  inline?: boolean
}

const clean = (s: string): string => s.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]/g, '').replace(/\s+/g, ' ').trim()
const plain = (s: string): string => clean(s).replace(/[:*\s]+$/, '')
const short = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** The things as text, one line for each block. Usable things carry their number in brackets. */
export function written(all: Item[]): string[] {
  // The words in front of a field are its name as well. Once is enough.
  const items = all.filter((i, k) => { const next = all[k + 1]; return !(i.n === null && i.kind === 'text' && next?.n && plain(next.name) === plain(i.name)) })
  const lines: string[] = []
  let line = ''
  const end = (): void => { const t = line.trim(); if (t && t !== lines.at(-1)) lines.push(t); line = '' }
  for (const i of items) {
    const name = short(clean(i.name), i.n === null ? 1_200 : 160)
    const value = i.value === undefined ? '' : ` holds "${short(clean(i.value), 300)}"`
    const states = i.states?.length ? ` (${i.states.join(', ')})` : ''
    const text = i.n === null ? (i.kind === 'text' ? name : i.kind === 'heading' ? `# ${name}` : `${i.kind}${name ? ` "${name}"` : ''}:`) : `[${i.n}] ${i.kind}${name ? ` "${name}"` : ''}${value}${states}`
    if (!text) continue
    if (!i.inline) end()
    line += `${line ? ' ' : ''}${text}`
    if (!i.inline && i.kind !== 'text') end()
  }
  end()
  return lines
}

export interface Seen { lines: string[]; at: string }
/** What the model gets back. After a step it is mostly what is new, so a long page isn't read again each time. */
export function shown(lines: string[], o: { before?: string[]; part?: number; find?: string; max: number }): string {
  if (!lines.length) return 'Nothing readable is here. It may still be loading, or it is only a picture.'
  if (o.find) {
    const words = clean(o.find).toLowerCase()
    const hits = lines.flatMap((l, k) => (l.toLowerCase().includes(words) ? [k] : []))
    if (!hits.length) return `"${o.find}" is not here. ${lines.length} lines were looked through.`
    const near = [...new Set(hits.flatMap((k) => [k - 1, k, k + 1]))].filter((k) => k >= 0 && k < lines.length).sort((a, b) => a - b)
    return cut(near.map((k, i) => (i && near[i - 1] !== k - 1 ? `…\n${lines[k]}` : lines[k]!)), 1, o.max)
  }
  if (o.before) {
    const old = new Map<string, number>()
    for (const l of o.before) old.set(l, (old.get(l) ?? 0) + 1)
    const fresh = lines.filter((l) => { const k = old.get(l) ?? 0; if (k) old.set(l, k - 1); return !k })
    const gone = [...old.values()].reduce((a, b) => a + b, 0)
    if (!fresh.length) return gone ? `${gone} lines are gone, nothing new came. The rest is as before.` : 'Nothing visible changed.'
    if (fresh.length < lines.length * 0.6) return `${cut(fresh, 1, o.max)}\n(Only what is new or different is shown. The rest is as before.)`
  }
  return cut(lines, o.part ?? 1, o.max)
}
function cut(lines: string[], part: number, max: number): string {
  const parts: string[] = []
  let now = ''
  for (const l of lines) { const line = l.length > max ? `${l.slice(0, max - 1)}…` : l; if (now && now.length + line.length + 1 > max) { parts.push(now); now = '' } now += `${now ? '\n' : ''}${line}` }
  parts.push(now)
  if (part > parts.length) return `There are only ${parts.length} parts.`
  return parts.length === 1 ? parts[0]! : `${parts[part - 1]}\n(Part ${part} of ${parts.length}.${part < parts.length ? ` Look again with part ${part + 1} for more, or with find.` : ''})`
}
