/**
 * Reads the drawings that models write as text (the Mermaid way of writing) and lays them out: boxes with arrows, states, and who says what to whom.
 * What it doesn't know gives null, and then the text itself is shown. Nothing in here draws: `ui/Drawing.tsx` does, with the colours of the theme.
 */
export type Shape = 'box' | 'round' | 'pill' | 'circle' | 'question' | 'store' | 'begin' | 'end'
export interface Node { id: string; text: string; shape: Shape; group?: string }
export interface Edge { from: string; to: string; text: string; look: 'plain' | 'dotted' | 'thick'; /** Which ends have a point. */ head: boolean; tail: boolean }
export interface Group { id: string; title: string; inside?: string }
export interface Flow { kind: 'flow'; way: 'down' | 'up' | 'right' | 'left'; nodes: Node[]; edges: Edge[]; groups: Group[] }
export type Step = { is: 'says'; from: string; to: string; text: string; dotted: boolean; head: boolean } | { is: 'note'; over: string[]; side?: 'left' | 'right'; text: string } | { is: 'open'; word: string; text: string } | { is: 'else'; text: string } | { is: 'close' }
export interface Talk { kind: 'talk'; people: { id: string; name: string }[]; steps: Step[] }
export type Drawing = Flow | Talk

const MOST = 160, /** Signs, arrows and groups. More than this nobody could read, and it would hold up the window. */ LONGEST = 20_000, ARROWS = MOST * 2, GROUPS = 40
const clean = (t: string): string => t.trim().replace(/^"([^]*)"$/, '$1').replace(/^`([^]*)`$/, '$1').replace(/<br\s*\/?>/gi, '\n').replace(/\\n/g, '\n').replace(/<\/?[a-z][^<>]{0,80}>/gi, '').replace(/#(\w{1,8});/g, (all, n: string) => ({ quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ' })[n] ?? (/^\d+$/.test(n) && Number(n) < 0x10ffff ? String.fromCodePoint(Number(n)) : all)).replace(/&(quot|amp|lt|gt|nbsp);/g, (_, n: string) => ({ quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ' })[n]!).replace(/\*\*([^*]+)\*\*/g, '$1').split('\n').map((l) => l.trim()).join('\n').trim()

export function readDrawing(text: string): Drawing | null {
  if (text.length > LONGEST) return null
  // Remarks, and a block with settings in front, say nothing about the drawing.
  const lines = text.replace(/^\s*---\n[^]*?\n---\n/, '').replace(/%%\{[^]*?\}%%/g, '').split('\n').map((l) => l.replace(/^\s*%%.*$/, '').trim()).filter(Boolean), first = lines.shift() ?? ''
  try {
    const flow = /^(?:graph|flowchart)(?:-elk)?\s*(TB|TD|BT|LR|RL)?\s*;?$/i.exec(first)
    if (flow) return readFlow(lines, ({ BT: 'up', LR: 'right', RL: 'left' } as const)[(flow[1] ?? '').toUpperCase() as 'BT'] ?? 'down')
    if (/^stateDiagram(?:-v2)?$/i.test(first)) return readStates(lines)
    if (/^sequenceDiagram$/i.test(first)) return readTalk(lines)
  } catch { /* written in a way nobody here knows */ }
  return null
}

const SHAPES: [open: string, close: string, shape: Shape][] = [['([', '])', 'pill'], ['[[', ']]', 'box'], ['[(', ')]', 'store'], ['(((', ')))', 'circle'], ['((', '))', 'circle'], ['{{', '}}', 'box'], ['[/', '/]', 'box'], ['[\\', '\\]', 'box'], ['[/', '\\]', 'box'], ['[\\', '/]', 'box'], ['[', ']', 'box'], ['(', ')', 'round'], ['{', '}', 'question'], ['>', ']', 'box']]
const LINE = /^\s*(<|[xo](?=[-=]))?(--+|==+|-\.+-?)(?:([>xo])(?=[\s|&\w"([{]|$)|(?=\s*\|)|(?!>))/u

/** The parts between the signs `;` that don't stand in quotes. */
function cut(line: string): string[] {
  if (!line.includes(';')) return [line]
  const out: string[] = []
  let to = line.length, quoted = false
  // From the end on, because a quote that is never closed counts for nothing.
  for (let i = line.length - 1; i >= 0; i--) { if (line[i] === '"') quoted = !quoted; else if (line[i] === ';' && !quoted) { out.unshift(line.slice(i + 1, to)); to = i } }
  out.unshift(line.slice(0, to))
  return out
}

function readFlow(lines: string[], way: Flow['way']): Flow | null {
  const nodes = new Map<string, Node>(), edges: Edge[] = [], groups: Group[] = [], open: string[] = []
  const put = (id: string, text?: string, shape?: Shape): string => {
    const is = nodes.get(id)
    if (!is) nodes.set(id, { id, text: text ?? id, shape: shape ?? 'box', ...(open.length ? { group: open.at(-1)! } : {}) })
    else { if (text !== undefined) { is.text = text; is.shape = shape ?? is.shape } if (open.length && !is.group) is.group = open.at(-1)! }
    return id
  }
  /** One name, with the box around its words when there is one. */
  const one = (rest: string): { id: string; rest: string } => {
    const m = /^\s*([\p{L}\p{N}_](?:[\p{L}\p{N}_.]|-(?![-.>]))*)/u.exec(rest)
    if (!m) throw new Error('no name')
    let after = rest.slice(m[0].length), text: string | undefined, shape: Shape | undefined
    for (const [a, b, s] of SHAPES) {
      if (!after.startsWith(a)) continue
      // Words in quotes may hold the sign that closes the box.
      const quoted = after.slice(a.length).match(/^\s*"([^"]*)"\s*/), end = quoted ? (after.startsWith(b, a.length + quoted[0].length) ? a.length + quoted[0].length : -1) : after.indexOf(b, a.length)
      if (end < 0) continue
      text = clean(after.slice(a.length, end)); shape = s; after = after.slice(end + b.length); break
    }
    after = after.replace(/^:::[\w-]+/, '')
    return { id: put(m[1]!, text, shape), rest: after }
  }
  const some = (rest: string): { ids: string[]; rest: string } => { const ids: string[] = []; for (;;) { const n = one(rest); ids.push(n.id); rest = n.rest; const and = /^\s*&/.exec(rest); if (!and) return { ids, rest }; rest = rest.slice(and[0].length) } }
  for (const whole of lines) for (const line of cut(whole).map((l) => l.trim()).filter(Boolean)) {
    if (/^(?:classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/.test(line)) continue
    const sub = /^subgraph\b\s*(.*)$/.exec(line)
    if (sub) { if (groups.length >= GROUPS) return null; const m = /^([\w.-]+)\s*\[(.+)\]$/.exec(sub[1]!), id = m?.[1] ?? (sub[1]!.trim() || `group ${groups.length}`); groups.push({ id, title: clean(m?.[2] ?? sub[1]!), ...(open.length ? { inside: open.at(-1)! } : {}) }); open.push(id); continue }
    if (line === 'end') { open.pop(); continue }
    let { ids, rest } = some(line)
    while (rest.trim()) {
      const m = LINE.exec(rest)
      if (!m) throw new Error('no line')
      let text = '', head = m[3], used = m[0].length
      const look = m[2]!.startsWith('=') ? 'thick' as const : m[2]!.includes('.') ? 'dotted' as const : 'plain' as const
      // -- words -->
      if (!m[3] && !/^\s*\|/.test(rest.slice(used))) { const between = (look === 'thick' ? /^\s*(.+?)\s*==+(?:(>)|([xo])(?=\s|$)|(?=\s|$))/ : look === 'dotted' ? /^\s*(.+?)\s*\.+-(?:(>)|([xo])(?=\s|$)|(?=\s|$))/ : /^\s*(.+?)\s*--+(?:(>)|([xo])(?=\s|$)|(?=\s|$))/).exec(rest.slice(used)); if (between && m[2]!.length <= 3) { text = between[1]!; head = between[2] ?? between[3]; used += between[0].length } }
      rest = rest.slice(used)
      const bar = /^\s*\|([^|]*)\|/.exec(rest)
      if (bar) { text = bar[1]!; rest = rest.slice(bar[0].length) }
      const to = some(rest)
      if (nodes.size > MOST || edges.length + ids.length * to.ids.length > ARROWS) return null
      for (const a of ids) for (const b of to.ids) edges.push({ from: a, to: b, text: clean(text), look, head: !!head, tail: !!m[1] })
      ids = to.ids; rest = to.rest
    }
  }
  // An arrow can lead to a whole group. Then it leads to the first thing in it.
  for (const g of groups) if (nodes.has(g.id)) { const inside = [...nodes.values()].find((n) => n.group === g.id && n.id !== g.id); if (inside) { nodes.delete(g.id); for (const e of edges) { if (e.from === g.id) e.from = inside.id; if (e.to === g.id) e.to = inside.id } } }
  return nodes.size && nodes.size <= MOST && edges.length <= ARROWS ? { kind: 'flow', way, nodes: [...nodes.values()], edges, groups } : null
}

function readStates(lines: string[]): Flow | null {
  const nodes = new Map<string, Node>(), edges: Edge[] = [], groups: Group[] = [], open: string[] = []
  let way: Flow['way'] = 'down', note = false
  const put = (id: string): Node => { let n = nodes.get(id); if (!n) nodes.set(id, n = { id, text: id, shape: 'round', ...(open.length ? { group: open.at(-1)! } : {}) }); return n }
  const point = (id: string, begins: boolean): string => { if (id !== '[*]') return put(id).id; const n = put(`${begins ? 'begin' : 'end'} ${open.at(-1) ?? ''}`); n.shape = begins ? 'begin' : 'end'; n.text = ''; return n.id }
  for (const line of lines) {
    if (note) { if (/^end note$/i.test(line)) note = false; continue }
    const turn = /^direction\s+(TB|TD|BT|LR|RL)$/i.exec(line)
    if (turn) { if (!open.length) way = ({ BT: 'up', LR: 'right', RL: 'left' } as const)[turn[1]!.toUpperCase() as 'BT'] ?? 'down'; continue }
    if (/^note\b/i.test(line)) { note = !line.includes(':'); continue }
    if (/^(?:classDef|class|hide|--)/.test(line)) continue
    if (line === '}') { open.pop(); continue }
    const group = /^state\s+(?:"([^"]+)"\s+as\s+)?([\w.-]+)\s*\{$/.exec(line), named = /^state\s+"([^"]+)"\s+as\s+([\w.-]+)$/.exec(line), kind = /^state\s+([\w.-]+)\s+<<(\w+)>>$/.exec(line), go = /^(\[\*\]|[\p{L}\p{N}_.-]+?)\s*-->\s*(\[\*\]|[\p{L}\p{N}_.-]+)\s*(?::\s*(.*))?$/u.exec(line), says = /^([\p{L}\p{N}_.-]+)\s*:\s*(.+)$/u.exec(line)
    if (group) { groups.push({ id: group[2]!, title: clean(group[1] ?? group[2]!), ...(open.length ? { inside: open.at(-1)! } : {}) }); open.push(group[2]!) } else if (named) put(named[2]!).text = clean(named[1]!)
    else if (kind) { const n = put(kind[1]!); if (kind[2] === 'choice') { n.shape = 'question'; n.text = '' } else { n.shape = 'begin'; n.text = '' } } else if (go) edges.push({ from: point(go[1]!, true), to: point(go[2]!, false), text: clean(go[3] ?? ''), look: 'plain', head: true, tail: false })
    else if (says) { const n = put(says[1]!); n.text = n.text === n.id ? clean(says[2]!) : `${n.text}\n${clean(says[2]!)}` } else if (/^(?:state\s+)?[\p{L}\p{N}_.-]+$/u.test(line)) put(line.replace(/^state\s+/, '')); else return null
  }
  for (const g of groups) if (nodes.has(g.id)) { const inside = [...nodes.values()].find((n) => n.group === g.id && n.shape !== 'begin') ?? [...nodes.values()].find((n) => n.group === g.id); if (inside) { nodes.delete(g.id); for (const e of edges) { if (e.from === g.id) e.from = inside.id; if (e.to === g.id) e.to = inside.id } } }
  return nodes.size && nodes.size <= MOST && edges.length <= ARROWS && groups.length <= GROUPS ? { kind: 'flow', way, nodes: [...nodes.values()], edges, groups } : null
}

function readTalk(lines: string[]): Talk | null {
  const people: Talk['people'] = [], steps: Step[] = [], open: boolean[] = []
  const who = (id: string, name?: string): string => { const is = people.find((p) => p.id === id); if (!is) people.push({ id, name: name ?? id }); else if (name) is.name = name; return id }
  for (const line of lines) {
    if (/^(?:autonumber|activate|deactivate|destroy|link|links|accTitle|accDescr|title)\b/i.test(line)) continue
    const person = /^(?:create\s+)?(?:participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/i.exec(line), note = /^note\s+(over|left of|right of)\s+([^:]+):\s*(.*)$/i.exec(line), block = /^(loop|alt|opt|par|critical|break|rect|box)\b\s*(.*)$/i.exec(line), other = /^(?:else|and|option)\b\s*(.*)$/i.exec(line)
    if (person) { who(person[1]!.trim(), person[2] ? clean(person[2]) : undefined); continue }
    if (note) { const over = note[2]!.split(',').map((x) => who(x.trim())); steps.push({ is: 'note', over, text: clean(note[3]!), ...(/over/i.test(note[1]!) ? {} : { side: /left/i.test(note[1]!) ? 'left' as const : 'right' as const }) }); continue }
    // A coloured ground or a frame around people says nothing by itself.
    if (block) { const plain = /^(?:rect|box)$/i.test(block[1]!); open.push(!plain); if (!plain) steps.push({ is: 'open', word: ({ loop: 'Again', alt: 'If', opt: 'Maybe', par: 'At once', critical: 'Must', break: 'Stop' } as Record<string, string>)[block[1]!.toLowerCase()]!, text: clean(block[2]!) }); continue }
    if (other) { steps.push({ is: 'else', text: clean(other[1]!) }); continue }
    if (line === 'end') { if (open.pop()) steps.push({ is: 'close' }); continue }
    const says = /^(.+?)\s*(<<)?(--?)(>>|>|x|\))\s*[+-]?\s*([^:]+?)\s*(?::\s*(.*))?$/.exec(line)
    if (!says) return null
    steps.push({ is: 'says', from: who(says[1]!.trim()), to: who(says[5]!.trim()), text: clean(says[6] ?? ''), dotted: says[3] === '--', head: says[4] !== '>' })
  }
  while (open.length) if (open.pop()) steps.push({ is: 'close' })
  return people.length && people.length <= 24 && steps.length <= 300 ? { kind: 'talk', people, steps } : null
}

/* ---- where everything stands ---- */
export type Measure = (line: string) => number
export interface Box { x: number; y: number; w: number; h: number }
export interface Words extends Box { lines: string[] }
export interface Path { d: string; look: Edge['look']; /** Points of the arrows, as places with the way they look in degrees. */ heads: { x: number; y: number; turn: number }[] }
export interface Sheet { w: number; h: number; plates: (Words & { /** So far from its left edge the title begins. */ inset: number })[]; boxes: (Words & { shape: Shape })[]; paths: Path[]; labels: Words[]; /** Thin lines, only for a talk. */ rails: { x1: number; y1: number; x2: number; y2: number }[] }

export const LINE_HEIGHT = 19
const WIDEST = 210
/** Breaks words into lines that aren't wider than this. */
export function wrap(text: string, measure: Measure, widest = WIDEST): string[] {
  const out: string[] = []
  for (const part of text.split('\n')) {
    let line = ''
    for (const w of part.split(/\s+/)) { const next = line ? `${line} ${w}` : w; if (line && measure(next) > widest) { out.push(line); line = w } else line = next }
    out.push(line)
  }
  return out
}
const sizeOf = (lines: string[], measure: Measure, x: number, y: number): { w: number; h: number } => ({ w: Math.ceil(Math.max(0, ...lines.map(measure))) + x * 2, h: lines.length * LINE_HEIGHT + y * 2 })

interface Spot { id: string; w: number; h: number; rank: number; at: number; group?: string }
function layFlow(f: Flow, measure: Measure): Sheet {
  const flat = f.way === 'left' || f.way === 'right', GAP = 26, RANK = (f.edges.some((e) => e.text) ? 21 : 38) + (f.groups.length ? (flat ? 4 : 12) : 0), STEP = f.edges.some((e) => e.text) ? 2 : 1
  const words = new Map<string, string[]>(), spots = new Map<string, Spot>()
  for (const n of f.nodes) {
    const lines = n.text ? wrap(n.text, measure, n.shape === 'question' || n.shape === 'circle' ? 130 : WIDEST) : [], s = sizeOf(lines, measure, 15, 9)
    if (n.shape === 'question') { if (lines.length) { s.w = Math.round(s.w * 1.35 + 18); s.h = Math.round(s.h * 1.5 + 14) } else { s.w = 26; s.h = 26 } }
    if (n.shape === 'circle') s.w = s.h = Math.max(s.w, s.h) + 6
    if (n.shape === 'store') s.h += 12
    if (n.shape === 'begin' || n.shape === 'end') s.w = s.h = 16
    words.set(n.id, lines); spots.set(n.id, { id: n.id, w: flat ? s.h : Math.max(s.w, 36), h: flat ? Math.max(s.w, 36) : s.h, rank: 0, at: 0, ...(n.group ? { group: n.group } : {}) })
  }
  const real = f.edges.filter((e) => e.from !== e.to), out = new Map<string, string[]>(), state = new Map<string, 1 | 2>(), back = new Set<Edge>()
  for (const e of real) out.set(e.from, [...(out.get(e.from) ?? []), e.to])
  // An arrow that leads back to where the way came from is laid the other way round.
  const visit = (first: string): void => { const stack: [string, number][] = [[first, 0]]; state.set(first, 1); while (stack.length) { const top = stack.at(-1)!, to = out.get(top[0])?.[top[1]++]; if (to === undefined) { state.set(top[0], 2); stack.pop() } else if (!state.has(to)) { state.set(to, 1); stack.push([to, 0]) } else if (state.get(to) === 1) for (const e of real) if (e.from === top[0] && e.to === to) back.add(e) } }
  for (const n of f.nodes) if (!real.some((e) => e.to === n.id) && !state.has(n.id)) visit(n.id)
  for (const n of f.nodes) if (!state.has(n.id)) visit(n.id)
  const ends = (e: Edge): [string, string] => (back.has(e) ? [e.to, e.from] : [e.from, e.to])
  for (let i = 0, moved = true; moved && i <= f.nodes.length; i++) { moved = false; for (const e of real) { const [a, b] = ends(e), min = spots.get(a)!.rank + STEP; if (spots.get(b)!.rank < min) { spots.get(b)!.rank = min; moved = true } } }
  // What nothing leads to stands right before the first thing it leads to, not at the very top.
  for (const n of f.nodes) { const s = spots.get(n.id)!; if (!real.some((e) => ends(e)[1] === n.id)) { const next = real.filter((e) => ends(e)[0] === n.id).map((e) => spots.get(ends(e)[1])!.rank); if (next.length) s.rank = Math.max(s.rank, Math.min(...next) - STEP) } }
  // A long arrow gets a place in every rank it passes, and its words stand in the middle one.
  const chains = new Map<Edge, Spot[]>(), labels = new Map<Edge, { spot: Spot; lines: string[] }>()
  for (const [k, e] of real.entries()) {
    const [a, b] = ends(e), x = spots.get(a)!, y = spots.get(b)!, chain = [x], group = x.group === y.group ? x.group : undefined, half = x.rank + Math.floor((y.rank - x.rank) / 2)
    for (let r = x.rank + 1; r < y.rank; r++) {
      const s: Spot = { id: ` ${k} ${r}`, w: 2, h: 0, rank: r, at: 0, ...(group ? { group } : {}) }
      if (r === half && e.text) { const lines = wrap(e.text, measure, 150), size = sizeOf(lines, measure, 4, 2); s.w = flat ? size.h : size.w; s.h = flat ? size.w : size.h; labels.set(e, { spot: s, lines }) }
      spots.set(s.id, s); chain.push(s)
    }
    chain.push(y); chains.set(e, chain)
  }
  const ranks: Spot[][] = []
  for (const s of spots.values()) (ranks[s.rank] ??= []).push(s)
  for (let i = 0; i < ranks.length; i++) ranks[i] ??= []
  const ups = new Map<string, Spot[]>(), downs = new Map<string, Spot[]>()
  for (const c of chains.values()) for (let i = 1; i < c.length; i++) { downs.set(c[i - 1]!.id, [...(downs.get(c[i - 1]!.id) ?? []), c[i]!]); ups.set(c[i]!.id, [...(ups.get(c[i]!.id) ?? []), c[i - 1]!]) }
  const crossings = (): number => { let n = 0; for (let r = 1; r < ranks.length; r++) { const pairs = ranks[r]!.flatMap((s, i) => (ups.get(s.id) ?? []).map((u) => [ranks[r - 1]!.indexOf(u), i] as const)); for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) if ((pairs[i]![0] - pairs[j]![0]) * (pairs[i]![1] - pairs[j]![1]) < 0) n++ } return n }
  const sort = (rank: Spot[], by: Map<string, Spot[]>, beside: Spot[] | undefined): void => {
    if (!beside) return
    const place = new Map(beside.map((s, i) => [s.id, i])), want = new Map(rank.map((s, i) => { const all = (by.get(s.id) ?? []).map((x) => place.get(x.id)!).filter((x) => x !== undefined); return [s.id, all.length ? all.reduce((a, b) => a + b, 0) / all.length : i] })), groups = new Map<string, number[]>()
    for (const s of rank) if (s.group) groups.set(s.group, [...(groups.get(s.group) ?? []), want.get(s.id)!])
    // What belongs to a group stays together.
    const key = (s: Spot): number => (s.group ? groups.get(s.group)!.reduce((a, b) => a + b, 0) / groups.get(s.group)!.length : want.get(s.id)!), was = new Map(rank.map((s, i) => [s.id, i]))
    rank.sort((a, b) => key(a) - key(b) || (a.group ?? '').localeCompare(b.group ?? '') || want.get(a.id)! - want.get(b.id)! || was.get(a.id)! - was.get(b.id)!)
  }
  if (spots.size < 700) {
    let best = crossings(), order = ranks.map((r) => [...r])
    for (let i = 0; i < 8 && best > 0; i++) {
      if (i % 2 === 0) for (let r = 1; r < ranks.length; r++) sort(ranks[r]!, ups, ranks[r - 1]); else for (let r = ranks.length - 2; r >= 0; r--) sort(ranks[r]!, downs, ranks[r + 1])
      const now = crossings()
      if (now < best || (i === 0 && f.groups.length > 0)) { best = now; order = ranks.map((r) => [...r]) }
    }
    order.forEach((r, i) => { ranks[i] = r })
  }
  // Each one wants to stand in the middle of what it hangs on, and nobody comes too near.
  const room = (a: Spot, b: Spot): number => (a.w + b.w) / 2 + (a.id.startsWith(' ') && b.id.startsWith(' ') ? 14 : GAP) + (a.group !== b.group ? 16 : 0)
  for (const r of ranks) { let x = 0; r.forEach((s, i) => { x = i ? x + room(r[i - 1]!, s) : 0; s.at = x }); const mid = x / 2; for (const s of r) s.at -= mid }
  const settle = (r: Spot[], by: Map<string, Spot[]>): void => {
    const want = r.map((s) => { const all = (by.get(s.id) ?? []).map((x) => x.at); return all.length ? all.reduce((a, b) => a + b, 0) / all.length : s.at }), left = [...want], right = [...want]
    for (let i = 1; i < r.length; i++) left[i] = Math.max(left[i]!, left[i - 1]! + room(r[i - 1]!, r[i]!))
    for (let i = r.length - 2; i >= 0; i--) right[i] = Math.min(right[i]!, right[i + 1]! - room(r[i]!, r[i + 1]!))
    r.forEach((s, i) => { s.at = (left[i]! + right[i]!) / 2 })
  }
  for (let i = 0; i < 12; i++) { if (i % 2 === 0) for (const r of ranks) settle(r, ups); else for (const r of [...ranks].reverse()) settle(r, downs) }
  // Things of others step aside where a group would stand around them.
  const within = (id: string | undefined, g: string): boolean => { for (let i = id, n = 0; i && n < 20; n++) { if (i === g) return true; i = f.groups.find((x) => x.id === i)?.inside } return false }
  for (let round = 0; round < 4 && f.groups.length; round++) for (const g of f.groups) {
    const mine = f.nodes.map((n) => spots.get(n.id)!).filter((s) => within(s.group, g.id))
    if (!mine.length) continue
    // Between two plates there is room for the title of the lower one.
    const gap = (s: Spot): number => (s.group ? (flat ? 58 : 36) : flat ? 40 : 28), low = Math.min(...mine.map((s) => s.at - s.w / 2)), high = Math.max(...mine.map((s) => s.at + s.w / 2)), mid = mine.reduce((a, s) => a + s.at, 0) / mine.length, from = Math.min(...mine.map((s) => s.rank)), to = Math.max(...mine.map((s) => s.rank))
    for (let r = from; r <= to; r++) {
      const others = ranks[r]!.filter((s) => !s.id.startsWith(' ') && !within(s.group, g.id)), after = others.filter((s) => s.at >= mid).sort((a, b) => a.at - b.at), before = others.filter((s) => s.at < mid).sort((a, b) => b.at - a.at)
      after.forEach((s, i) => { s.at = Math.max(s.at, i ? after[i - 1]!.at + room(after[i - 1]!, s) : high + gap(s) + s.w / 2) }); before.forEach((s, i) => { s.at = Math.min(s.at, i ? before[i - 1]!.at - room(s, before[i - 1]!) : low - gap(s) - s.w / 2) })
    }
  }
  // From here on in the direction the drawing really has.
  const tops: number[] = [], highs = ranks.map((r) => Math.max(0, ...r.map((s) => s.h)))
  highs.reduce((y, h, i) => { tops[i] = y; return y + h + RANK }, 0)
  const total = tops.at(-1)! + highs.at(-1)!, turned = f.way === 'up' || f.way === 'left'
  const box = (s: Spot): Box => { const y = tops[s.rank]! + (highs[s.rank]! - s.h) / 2, v = turned ? total - y - s.h : y; return flat ? { x: v, y: s.at - s.w / 2, w: s.h, h: s.w } : { x: s.at - s.w / 2, y: v, w: s.w, h: s.h } }
  const boxes = f.nodes.map((n) => ({ ...box(spots.get(n.id)!), lines: words.get(n.id)!, shape: n.shape })), at = new Map(f.nodes.map((n, i) => [n.id, boxes[i]!]))
  const plates: Sheet['plates'] = []
  for (const g of [...f.groups].reverse()) {
    const inside = (id: string | undefined): boolean => within(id, g.id), mine = f.nodes.filter((n) => inside(n.group)), others = f.nodes.filter((n) => !inside(n.group))
    if (!mine.length) continue
    const deep = 1 + Math.max(0, ...f.groups.filter((x) => x.id !== g.id && inside(x.id)).map((x) => { let d = 0; for (let i: string | undefined = x.id; i && i !== g.id; d++) i = f.groups.find((y) => y.id === i)?.inside; return d })), pad = 12 * deep, all = mine.map((n) => at.get(n.id)!), lines = wrap(g.title, measure, 260), head = lines.length * LINE_HEIGHT + 4
    const x = Math.min(...all.map((b) => b.x)) - pad, y = Math.min(...all.map((b) => b.y)) - pad - head * deep, right = Math.max(...all.map((b) => b.x + b.w), x + Math.max(...lines.map(measure)) + 12) + pad, low = Math.max(...all.map((b) => b.y + b.h)) + pad
    // A plate that would lie under something of others would say something wrong.
    if (others.some((n) => { const b = at.get(n.id)!; return b.x < right && b.x + b.w > x && b.y < low && b.y + b.h > y })) continue
    plates.unshift({ x, y, w: right - x, h: low - y, lines, inset: 12 })
  }
  const paths: Path[] = [], names: Words[] = []
  // Arrows that leave a box at the same side stand next to each other, in the order in which they lead away.
  const ports = new Map<string, number>()
  for (const s of f.nodes.map((n) => spots.get(n.id)!)) for (const end of [true, false]) {
    const shape = f.nodes.find((n) => n.id === s.id)!.shape, all = [...chains].filter(([, c]) => (end ? c[0] : c.at(-1)) === s).map(([e, c]) => ({ e, at: (end ? c[1]! : c.at(-2)!).at }))
    if (all.length < 2 || shape === 'question' || shape === 'circle' || shape === 'begin' || shape === 'end') continue
    const wide = Math.min(16, (s.w - 14) / all.length)
    all.sort((a, b) => a.at - b.at).forEach(({ e }, i) => ports.set(`${real.indexOf(e)} ${end}`, (i - (all.length - 1) / 2) * wide))
  }
  for (const e of f.edges) {
    const a = at.get(e.from)!, b = at.get(e.to)!
    if (e.from === e.to) { const x = a.x + a.w, y = a.y + a.h / 2; paths.push({ d: `M${x} ${y - 7}C${x + 30} ${y - 22} ${x + 30} ${y + 22} ${x + 1} ${y + 7}`, look: e.look, heads: e.head ? [{ x: x + 1, y: y + 7, turn: 205 }] : [] }); if (e.text) { const lines = wrap(e.text, measure, 120), s = sizeOf(lines, measure, 0, 0); names.push({ x: x + 28, y: y - s.h / 2, ...s, lines }) } continue }
    const chain = chains.get(e)!, label = labels.get(e), dir = turned ? -1 : 1, k = real.indexOf(e)
    /** Along the way of the drawing, and across it. */
    const near = (s: Spot, end: boolean, aside = 0): [number, number] => { const q = box(s), along = flat ? (end === dir > 0 ? q.x + q.w : q.x) : end === dir > 0 ? q.y + q.h : q.y; return [along, (flat ? q.y + q.h / 2 : q.x + q.w / 2) + aside] }
    /** Straight through a whole rank, so that it touches nothing that stands there. */
    const edge = (s: Spot, end: boolean): [number, number] => { const v = tops[s.rank]! + (end ? highs[s.rank]! : 0); return [turned ? total - v : v, near(s, end)[1]] }
    const pieces: [number, number][][] = [[near(chain[0]!, true, ports.get(`${k} true`))]]
    for (const s of chain.slice(1, -1)) if (s === label?.spot) { pieces.at(-1)!.push(edge(s, false), near(s, false)); pieces.push([near(s, true), edge(s, true)]) } else pieces.at(-1)!.push(edge(s, false), edge(s, true))
    pieces.at(-1)!.push(near(chain.at(-1)!, false, ports.get(`${k} false`)))
    const p = ([along, across]: [number, number]): string => (flat ? `${along.toFixed(1)} ${across.toFixed(1)}` : `${across.toFixed(1)} ${along.toFixed(1)}`)
    const d = pieces.map((all) => all.slice(1).reduce((t, to, i) => { const from = all[i]!, mid = (from[0] + to[0]) / 2; return `${t}C${p([mid, from[1]])} ${p([mid, to[1]])} ${p(to)}` }, `M${p(all[0]!)}`)).join('')
    const first = pieces[0]![0]!, last = pieces.at(-1)!.at(-1)!, on = flat ? (dir > 0 ? 0 : 180) : dir > 0 ? 90 : 270, headAt = back.has(e) ? first : last, tailAt = back.has(e) ? last : first, spotAt = (q: [number, number], turn: number): { x: number; y: number; turn: number } => ({ x: flat ? q[0] : q[1], y: flat ? q[1] : q[0], turn: turn % 360 })
    paths.push({ d, look: e.look, heads: [...(e.head ? [spotAt(headAt, back.has(e) ? on + 180 : on)] : []), ...(e.tail ? [spotAt(tailAt, back.has(e) ? on : on + 180)] : [])] })
    if (label) names.push({ ...box(label.spot), lines: label.lines })
  }
  return frame({ plates, boxes, paths, labels: names, rails: [] })
}
/** The least or the most of many numbers. As arguments of Math.min, some ten thousands would be too many. */
const least = (all: number[]): number => all.reduce((a, b) => (b < a ? b : a), Infinity), most = (all: number[]): number => all.reduce((a, b) => (b > a ? b : a), -Infinity)
/** Moves everything so that it begins at the top left. */
function frame(s: Omit<Sheet, 'w' | 'h'>): Sheet {
  const all: Box[] = [...s.plates, ...s.boxes, ...s.labels], numbers = s.paths.flatMap((p) => [...p.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const)), x = Math.min(least(all.map((b) => b.x)), least(numbers.map((n) => n[0]))) - 4, y = Math.min(least(all.map((b) => b.y)), least(numbers.map((n) => n[1]))) - 4
  const by = <T extends Box>(b: T): T => ({ ...b, x: b.x - x, y: b.y - y })
  return {
    w: Math.max(most(all.map((b) => b.x + b.w)), most(numbers.map((n) => n[0]))) - x + 4, h: Math.max(most(all.map((b) => b.y + b.h)), most(numbers.map((n) => n[1]))) - y + 4, plates: s.plates.map(by), boxes: s.boxes.map(by), labels: s.labels.map(by), rails: s.rails.map((r) => ({ x1: r.x1 - x, x2: r.x2 - x, y1: r.y1 - y, y2: r.y2 - y })),
    paths: s.paths.map((p) => ({ ...p, d: p.d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a: string, b: string) => `${(Number(a) - x).toFixed(1)} ${(Number(b) - y).toFixed(1)}`), heads: p.heads.map((h) => ({ ...h, x: h.x - x, y: h.y - y })) })),
  }
}

function layTalk(t: Talk, measure: Measure): Sheet {
  const names = t.people.map((p) => wrap(p.name, measure, 150)), sizes = names.map((n) => sizeOf(n, measure, 14, 8)), index = new Map(t.people.map((p, i) => [p.id, i])), gaps = t.people.map((_, i) => (i ? (sizes[i - 1]!.w + sizes[i]!.w) / 2 + 24 : 0))
  const texts = t.steps.map((s) => (s.is === 'says' || s.is === 'note' ? wrap(s.text, measure, s.is === 'note' ? 180 : 230) : []))
  // Words between two neighbours push them apart, words over a longer way spread over it.
  t.steps.forEach((s, k) => { if (s.is !== 'says' || s.from === s.to) { if (s.is === 'says') { const i = index.get(s.from)! + 1; if (gaps[i] !== undefined) gaps[i] = Math.max(gaps[i]!, sizeOf(texts[k]!, measure, 24, 0).w + 20) } return } const [a, b] = [index.get(s.from)!, index.get(s.to)!].sort((x, y) => x - y) as [number, number], need = sizeOf(texts[k]!, measure, 16, 0).w, has = gaps.slice(a + 1, b + 1).reduce((x, y) => x + y, 0); if (need > has) for (let i = a + 1; i <= b; i++) gaps[i] = gaps[i]! + (need - has) / (b - a) })
  const xs: number[] = []
  gaps.reduce((x, g, i) => (xs[i] = x + g), 0)
  const top = Math.max(...sizes.map((s) => s.h)), boxes: Sheet['boxes'] = names.map((lines, i) => ({ x: xs[i]! - sizes[i]!.w / 2, y: top - sizes[i]!.h, ...sizes[i]!, lines, shape: 'box' as const })), paths: Path[] = [], labels: Words[] = [], plates: Sheet['plates'] = [], rails: Sheet['rails'] = [], open: { y: number; lines: string[]; from: number; to: number; rail: number }[] = []
  let y = top + 14
  const touch = (...x: number[]): void => { for (const o of open) { o.from = Math.min(o.from, ...x); o.to = Math.max(o.to, ...x) } }, reach = (...x: number[]): void => { for (const o of open) o.rail = Math.min(o.rail, ...x) }
  t.steps.forEach((s, k) => {
    const lines = texts[k]!
    if (s.is === 'says') {
      const a = xs[index.get(s.from)!]!, b = xs[index.get(s.to)!]!, size = sizeOf(lines, measure, 0, 0), high = s.text ? size.h : 0, look = s.dotted ? 'dotted' as const : 'plain' as const
      if (a === b) { y += 8; if (s.text) labels.push({ x: a + 34, y: y + 13 - high / 2, ...size, lines }); paths.push({ d: `M${a} ${y}C${a + 36} ${y - 2} ${a + 36} ${y + 28} ${a} ${y + 26}`, look, heads: s.head ? [{ x: a, y: y + 26, turn: 180 }] : [] }); touch(a - 12, a + 40 + size.w); reach(a); y += Math.max(26, high) + 14; return }
      if (s.text) labels.push({ x: (a + b) / 2 - size.w / 2, y, ...size, lines })
      y += high + 4
      paths.push({ d: `M${a} ${y}L${b} ${y}`, look, heads: s.head ? [{ x: b, y, turn: b > a ? 0 : 180 }] : [] }); touch(a - 12, b - 12, a + 12, b + 12, (a + b) / 2 - size.w / 2 - 8, (a + b) / 2 + size.w / 2 + 8); reach(a, b); y += 18
    } else if (s.is === 'note') {
      const size = sizeOf(lines, measure, 12, 7), all = s.over.map((o) => xs[index.get(o)!]!), from = Math.min(...all), to = Math.max(...all), w = s.side ? size.w : Math.max(size.w, to - from + 40), x = s.side === 'left' ? from - w - 12 : s.side === 'right' ? to + 12 : (from + to) / 2 - w / 2
      boxes.push({ x, y, w, h: size.h, lines, shape: 'round' }); touch(x - 8, x + w + 8); reach(from); y += size.h + 14
    } else if (s.is === 'open') { y += 4; open.push({ y, lines: [s.text ? `${s.word}: ${s.text}` : s.word], from: Infinity, to: -Infinity, rail: Infinity }); y += LINE_HEIGHT + 14 } else if (s.is === 'else') {
      const o = open.at(-1)
      if (o) { y += 2; labels.push({ x: NaN, y: y + 6, w: measure(s.text ? `Or: ${s.text}` : 'Or'), h: LINE_HEIGHT, lines: [s.text ? `Or: ${s.text}` : 'Or'] }); rails.push({ x1: NaN, x2: NaN, y1: y, y2: y }); (o as { cuts?: number[] }).cuts = [...((o as { cuts?: number[] }).cuts ?? []), labels.length - 1, rails.length - 1]; y += LINE_HEIGHT + 16 }
    } else {
      const o = open.pop()
      if (o) {
        if (o.from > o.to) { o.from = xs[0]! - 20; o.to = xs.at(-1)! + 20 }
        const inset = (Number.isFinite(o.rail) ? Math.max(o.rail - o.from, 4) : 4) + 8
        o.to = Math.max(o.to, o.from + inset + measure(o.lines[0]!) + 12)
        plates.unshift({ x: o.from, y: o.y, w: o.to - o.from, h: y - o.y, lines: o.lines, inset }); touch(o.from - 8, o.to + 8)
        const cuts = (o as { cuts?: number[] }).cuts ?? []
        for (let i = 0; i < cuts.length; i += 2) { labels[cuts[i]!]!.x = o.from + inset; const r = rails[cuts[i + 1]!]!; r.x1 = o.from; r.x2 = o.to }
        y += 14
      }
    }
  })
  return frame({ plates, boxes, paths, labels, rails: [...xs.map((x) => ({ x1: x, x2: x, y1: top, y2: y })), ...rails] })
}
/** With `room` a drawing that would be much wider than this turns its way when that fits better. */
export function lay(d: Drawing, measure: Measure, room = Infinity): Sheet {
  if (d.kind === 'talk') return layTalk(d, measure)
  const s = layFlow(d, measure)
  if ((d.way !== 'right' && d.way !== 'left') || s.w <= room * 1.15) return s
  const other = layFlow({ ...d, way: 'down' }, measure)
  return other.w < s.w ? other : s
}
