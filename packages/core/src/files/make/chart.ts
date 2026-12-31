import { escape } from './html.ts'

export interface Chart { kind: 'bar' | 'line' | 'pie'; title: string; labels: string[]; series: { name: string; values: (number | null)[] }[]; unit?: string }
/** Eight colours whose neighbours stay apart for people who see colours differently. The order is part of that. */
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const INK = '#191919', SOFT = '#666666', LINE = '#e4e4e4', WHITE = '#ffffff', FONT = '\'Segoe UI\', system-ui, -apple-system, Arial, sans-serif'
export const WIDTH = 960

/** Round steps from the lowest to the highest value. Bars start at zero, because their length is the value. */
export function steps(low: number, high: number, zero: boolean): number[] {
  if (zero) { low = Math.min(0, low); high = Math.max(0, high) }
  if (low === high) { high = low + (Math.abs(low) || 1); if (!zero) low -= Math.abs(low) || 1 }
  const raw = (high - low) / 5, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find((m) => m * ten >= raw * 0.999)! * ten
  const from = Math.floor(low / step + 1e-9), to = Math.ceil(high / step - 1e-9)
  return Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)))
}
function short(n: number, compact: boolean): string {
  if (compact) for (const [size, mark] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const) if (Math.abs(n) >= size) return `${Number((n / size).toFixed(1)).toLocaleString('en-US')}${mark}`
  return n.toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) < 1 ? 3 : 2 })
}
const wide = (s: string, size: number): number => s.length * size * 0.56
const cut = (s: string, size: number, room: number): string => (wide(s, size) <= room ? s : `${s.slice(0, Math.max(1, Math.floor(room / (size * 0.56)) - 1)).trimEnd()}\u2026`)
const text = (x: number, y: number, s: string, o: { size?: number; color?: string; at?: string; bold?: boolean } = {}): string => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${o.size ?? 14}" fill="${o.color ?? SOFT}"${o.at ? ` text-anchor="${o.at}"` : ''}${o.bold ? ' font-weight="600"' : ''}>${escape(s)}</text>`

export function chartOf(c: Chart): { svg: string; width: number; height: number } {
  if (!c.labels.length || !c.series.length) throw new Error('A chart needs labels and at least one series of values.')
  for (const s of c.series) if (s.values.length !== c.labels.length) throw new Error(`The series "${s.name}" has ${s.values.length} values, but there are ${c.labels.length} labels. Both must be the same.`)
  if (c.series.length > COLORS.length) throw new Error(`A chart can show ${COLORS.length} series at most. Put the smallest together, or make two charts.`)
  const all = c.series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  if (!all.length) throw new Error('There are no values to show.')
  const unit = c.unit ? (c.unit === '%' ? '%' : ` ${c.unit}`) : ''
  // A share of a whole reads better as bars: people compare lengths, not angles.
  const flat = c.kind === 'pie' || (c.kind === 'bar' && c.series.length === 1 && (c.labels.length > 8 || c.labels.some((l) => wide(l, 14) > 110)))
  if (c.kind === 'pie' && c.series.length > 1) throw new Error('A pie shows one series. Use bar for several.')
  const parts: string[] = [], title = cut(c.title, 22, WIDTH - 60)
  parts.push(text(30, 42, title, { size: 22, color: INK, bold: true }))
  let top = 62
  if (c.series.length > 1) {
    let x = 30, y = 74
    for (const [i, s] of c.series.entries()) {
      const name = cut(s.name, 14, 260), w = 22 + wide(name, 14) + 22
      if (x + w > WIDTH - 30 && x > 30) { x = 30; y += 24 }
      parts.push(`<rect x="${x}" y="${y - 11}" width="12" height="12" rx="3" fill="${COLORS[i]}"/>`, text(x + 19, y, name, { color: INK }))
      x += w
    }
    top = y + 16
  } else if (c.series[0]!.name && c.series[0]!.name !== c.title) { parts.push(text(30, 68, cut(`${c.series[0]!.name}${c.unit ? `, in ${c.unit}` : ''}`, 14, WIDTH - 60))); top = 84 }
  let height: number
  if (flat) {
    const values = c.series[0]!.values, sum = values.reduce<number>((a, b) => a + (b ?? 0), 0), band = 38, share = c.kind === 'pie' && sum > 0 && all.every((v) => v >= 0)
    const left = Math.min(320, Math.max(...c.labels.map((l) => wide(l, 14))) + 44), low = Math.min(0, ...all), high = Math.max(0, ...all), end = (v: number): string => (share ? `${short(v, false)}${unit} (${Math.round((v / sum) * 100)}%)` : `${short(v, false)}${unit}`)
    const after = Math.max(...all.map((v) => wide(end(v), 14))) + 24, from = left + (low < 0 ? after : 0), span = WIDTH - 30 - after - from, at = (v: number): number => from + ((v - low) / (high - low || 1)) * span
    height = top + values.length * band + 24
    for (const [i, v] of values.entries()) {
      const y = top + i * band + 8
      parts.push(text(left - 14, y + 16, cut(c.labels[i]!, 14, left - 40), { at: 'end', color: INK }))
      if (v === null) continue
      parts.push(bar(at(Math.min(0, v)), y, Math.abs(at(v) - at(0)), 22, v < 0 ? 'left' : 'right', COLORS[0]!), text(v < 0 ? at(v) - 8 : at(v) + 8, y + 16, end(v), { at: v < 0 ? 'end' : 'start', color: INK }))
    }
    parts.push(`<line x1="${at(0).toFixed(1)}" x2="${at(0).toFixed(1)}" y1="${top}" y2="${height - 20}" stroke="${SOFT}"/>`)
  } else {
    height = 540
    const marks = steps(Math.min(...all), Math.max(...all), c.kind === 'bar'), compact = Math.max(...marks.map(Math.abs)) >= 10_000, low = marks[0]!, high = marks.at(-1)!
    const names = marks.map((m) => `${short(m, compact)}${unit}`), left = 30 + Math.max(...names.map((n) => wide(n, 13))) + 12, bottom = height - 44, ends = c.kind === 'line' && c.series.length <= 4
    const right = WIDTH - 30 - (ends ? Math.max(...c.series.map((s) => wide(short(s.values.findLast((v) => v !== null) ?? 0, compact) + unit, 13))) + 14 : 0), y = (v: number): number => bottom - ((v - low) / (high - low)) * (bottom - top - 14), slot = (right - left) / c.labels.length
    for (const [i, m] of marks.entries()) parts.push(`<line x1="${left.toFixed(1)}" x2="${right.toFixed(1)}" y1="${y(m).toFixed(1)}" y2="${y(m).toFixed(1)}" stroke="${m === 0 ? SOFT : LINE}"/>`, text(left - 10, y(m) + 5, names[i]!, { size: 13, at: 'end' }))
    const every = Math.max(1, Math.ceil(Math.min(150, Math.max(...c.labels.map((l) => wide(l, 13))) + 14) / slot))
    for (const [i, l] of c.labels.entries()) if (i % every === 0) parts.push(text(left + slot * (i + 0.5), bottom + 24, cut(l, 13, slot * every - 8), { size: 13, at: 'middle' }))
    if (c.kind === 'bar') {
      const n = c.series.length, thick = Math.max(2, Math.min(24 * (n === 1 ? 2 : 1), (slot * 0.72 - (n - 1) * 2) / n)), group = n * thick + (n - 1) * 2, tell = n * c.labels.length <= 16 && c.series.every((s) => s.values.every((v) => v === null || wide(short(v, compact), 12) <= thick + (n > 1 ? 1 : 14)))
      for (const [k, s] of c.series.entries()) for (const [i, v] of s.values.entries()) {
        if (v === null) continue
        const x = left + slot * (i + 0.5) - group / 2 + k * (thick + 2)
        parts.push(bar(x, Math.min(y(v), y(0)), thick, Math.abs(y(v) - y(0)), v < 0 ? 'down' : 'up', COLORS[k]!))
        if (tell) parts.push(text(x + thick / 2, v < 0 ? y(v) + 16 : y(v) - 6, short(v, compact), { size: 12, at: 'middle', color: INK }))
      }
    } else {
      const taken: number[] = []
      for (const [k, s] of c.series.entries()) {
        let path = '', pen = false
        for (const [i, v] of s.values.entries()) { if (v === null) { pen = false; continue } path += `${pen ? 'L' : 'M'}${(left + slot * (i + 0.5)).toFixed(1)} ${y(v).toFixed(1)}`; pen = true }
        const at = s.values.findLastIndex((v) => v !== null)
        if (at < 0) continue
        const v = s.values[at]!, x = left + slot * (at + 0.5)
        parts.push(`<path d="${path}" fill="none" stroke="${COLORS[k]}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`, ...(c.labels.length <= 24 ? s.values.flatMap((w, i) => (w === null ? [] : [`<circle cx="${(left + slot * (i + 0.5)).toFixed(1)}" cy="${y(w).toFixed(1)}" r="4" fill="${COLORS[k]}" stroke="${WHITE}" stroke-width="2"/>`])) : []))
        // Two ends at the same height would print their numbers over each other. The legend and the axis still tell them apart.
        if (ends && taken.every((t) => Math.abs(t - y(v)) > 15)) { taken.push(y(v)); parts.push(text(x + 10, y(v) + 5, `${short(v, compact)}${unit}`, { size: 13, color: INK })) }
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" font-family="${FONT}" role="img" aria-label="${escape(c.title)}"><rect width="100%" height="100%" fill="${WHITE}"/>${parts.join('')}</svg>`
  return { svg, width: WIDTH, height }
}
/** Round at the end of the value, square where it starts. */
function bar(x: number, y: number, w: number, h: number, to: 'up' | 'down' | 'left' | 'right', color: string): string {
  if (w < 0.5 || h < 0.5) return ''
  const r = Math.min(4, w / 2, h / 2), n = (v: number): string => v.toFixed(1)
  const c = { up: [r, r, 0, 0], down: [0, 0, r, r], left: [r, 0, 0, r], right: [0, r, r, 0] }[to] as [number, number, number, number]
  return `<path d="M${n(x + c[0])} ${n(y)}H${n(x + w - c[1])}Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + c[1])}V${n(y + h - c[2])}Q${n(x + w)} ${n(y + h)} ${n(x + w - c[2])} ${n(y + h)}H${n(x + c[3])}Q${n(x)} ${n(y + h)} ${n(x)} ${n(y + h - c[3])}V${n(y + c[0])}Q${n(x)} ${n(y)} ${n(x + c[0])} ${n(y)}Z" fill="${color}"/>`
}
