import type { ArtId } from '@app/shared'

/**
 * The backgrounds the app draws itself. Each gives the inside of an SVG for a size; `id` is a name for its own gradients, so two on one page don't mix.
 * They use the variables of the theme, so they change with it. Nothing moves and nothing is loaded. What looks scattered comes from dice that always fall the same, so a sky stays the same sky.
 */
type Draw = (w: number, h: number, id: string) => string
const n = (x: number): number => Math.round(x * 10) / 10
function dice(seed: number): () => number {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
/** The star of the logo: four long points with hollow sides. */
export function star(x: number, y: number, s: number, thin = 0.13): string {
  const k = s * thin * 0.55
  return `M${n(x)} ${n(y - s)}Q${n(x + k)} ${n(y - k)} ${n(x + s)} ${n(y)}Q${n(x + k)} ${n(y + k)} ${n(x)} ${n(y + s)}Q${n(x - k)} ${n(y + k)} ${n(x - s)} ${n(y)}Q${n(x - k)} ${n(y - k)} ${n(x)} ${n(y - s)}Z`
}
type Spot = ['accent' | 'accent-second', strength: number, x: number, y: number, wide: number]
function spots(w: number, h: number, id: string, all: Spot[]): string {
  const one = ([c, o, x, y, r]: Spot, i: number): string => `<radialGradient id="${id}${i}" gradientUnits="userSpaceOnUse" cx="${n(x * w)}" cy="${n(y * h)}" r="${n(r * w)}">${[[0, 1], [0.45, 0.38], [1, 0]].map(([at, k]) => `<stop offset="${at}" stop-color="var(--${c})" stop-opacity="${Math.round(o * k! * 100) / 100}"/>`).join('')}</radialGradient>`
  return `<defs>${all.map(one).join('')}</defs>${all.map((_, i) => `<rect width="${w}" height="${h}" fill="url(#${id}${i})"/>`).join('')}`
}
const many = (count: number, one: (i: number) => string): string => Array.from({ length: count }, (_, i) => one(i)).join('')

/** Sparks as one path for each strength, so a still sea of them stays a small drawing. */
function sparks(all: [x: number, y: number, size: number, strength: number, second?: boolean][]): string {
  const by = new Map<string, string>()
  for (const [x, y, q, a, second] of all) { const k = Math.min(5, Math.max(1, Math.ceil(a * 5))), key = `${second ? 'accent-second' : k === 5 ? 'ink' : 'accent-line'}|${k}`; by.set(key, `${by.get(key) ?? ''}M${n(x)} ${n(y)}h${n(q)}v${n(q)}h${n(-q)}z`) }
  return [...by].map(([key, d]) => { const [c, k] = key.split('|'); return `<path fill="var(--${c})" opacity="${Number(k) / 5}" d="${d}"/>` }).join('')
}

const DRAW: Record<Exclude<ArtId, 'none' | 'picture'>, Draw> = {
  // The four that live, as they look when they stand still.
  'live-embers': (w, h) => {
    const r = dice(11), all: Parameters<typeof sparks>[0] = [], k = Math.max(1, 720 / w)
    for (let band = 0; band < 4; band++) for (let i = 0; i < 360; i++) { const x = r(); all.push([x * w, h * (0.95 - band * 0.05) + Math.sin(x * (12 + band * 3)) * h * 0.022 * (1 + band * 0.4) + (r() - 0.5) * h * 0.02, (1.6 + r() * 2.2) * k, 0.9 - band * 0.18 - r() * 0.3, band === 0]) }
    for (let i = 0; i < 150; i++) { const y = r() ** 1.7; all.push([r() * w, h * (0.94 - y * 0.6), (1.5 + r() * 2.2) * k, (1 - y) * 0.85, r() > 0.6]) }
    return sparks(all)
  },
  'live-galaxy': (w, h) => {
    const r = dice(23), all: Parameters<typeof sparks>[0] = [], k = Math.max(1, 720 / w), far = Math.min(w * 0.46, h * 0.8)
    for (let i = 0; i < 2_400; i++) { const q = r() ** 0.75, turn = (i % 2) * Math.PI + q * 4.6 + (r() + r() - 1) * (i % 6 ? 0.9 : 3.1), x = Math.cos(turn) * (0.07 + q) * far, y = Math.sin(turn) * 0.44 * (0.07 + q) * far; all.push([w / 2 + x * 0.95 + y * 0.31, h * 0.42 - x * 0.31 + y * 0.95, (1.3 + r() * 1.6) * k, Math.min(1, 0.22 + 0.95 * Math.exp(-q * 2.4)), q > 0.62]) }
    return sparks(all)
  },
  'live-lights': (w, h) => {
    const r = dice(31), all: Parameters<typeof sparks>[0] = [], k = Math.max(1, 720 / w)
    for (let band = 0; band < 4; band++) for (let i = 0; i < 640; i++) { const x = r(), u = r() ** 1.7, wave = Math.sin(x * (4.2 + band) + band * 2.1) * 0.5 + Math.sin(x * (9 - band) + band * 4) * 0.27, ray = 0.5 + 0.5 * Math.sin(x * (46 + band * 13) + band) * Math.sin(x * 21 + band * 3); all.push([x * w, h * (0.04 + 0.062 * band + 0.075 * wave + u * (0.42 + 0.08 * band)), (1.4 + r() * 1.4) * k, (1 - u) ** 1.25 * (0.12 + 0.88 * ray ** 2) * 0.95, u < 0.14]) }
    return sparks(all)
  },
  'live-swarm': (w, h) => {
    // Three flocks, each a folded cloth that gets thin at its ends, with bands of light in it.
    const r = dice(17), all: Parameters<typeof sparks>[0] = [], k = Math.max(1, 720 / w)
    for (const [cx, cy, long, high, lean, count, second] of [[0.44, 0.42, 0.62, 0.27, -0.22, 1_500, false], [0.8, 0.27, 0.3, 0.13, 0.3, 480, true], [0.17, 0.72, 0.26, 0.11, 0.14, 380, true]] as const) for (let i = 0; i < count; i++) {
      const v = r() * 2 - 1, turn = r() * Math.PI * 2, R = 0.3 + 0.7 * r() ** 0.4, roll = turn + v * 2.3, x = v * R * long, y = Math.sin(roll) * Math.sqrt(1 - v * v) * R * high + Math.sin(v * 3.1 + lean * 5) * high * 0.55 - x * lean, light = Math.max(0, Math.sin(v * 7 + Math.cos(turn) * 2.4))
      all.push([cx * w + x * Math.min(w, h * 1.7), (cy + y) * h, (1.1 + r() ** 3 * 2 + light * 0.6) * k, 0.26 + 0.66 * light, second])
    }
    return sparks(all)
  },
  glow: (w, h, id) => spots(w, h, id, [['accent', 0.95, 0.5, 1.22, 0.62]]),
  dawn: (w, h, id) => spots(w, h, id, [['accent', 0.9, 1.05, 1.1, 0.75], ['accent-second', 0.85, 0.62, 1.3, 0.6]]),
  dusk: (w, h, id) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".75"/><stop offset=".45" stop-color="var(--accent-second)" stop-opacity=".32"/><stop offset=".8" stop-color="var(--accent-second)" stop-opacity="0"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#${id})"/>`,
  corners: (w, h, id) => spots(w, h, id, [['accent', 0.85, 0, 0, 0.42], ['accent-second', 0.8, 1, 1, 0.46]]),
  // Curtains of light: rays of different heights that stand side by side on a swinging line, out of focus.
  aurora: (w, h, id) => { const r = dice(97); return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent-second)" stop-opacity="0"/><stop offset=".6" stop-color="var(--accent)" stop-opacity=".6"/><stop offset=".95" stop-color="var(--accent-line)" stop-opacity=".95"/><stop offset="1" stop-color="var(--accent-line)" stop-opacity="0"/></linearGradient><filter id="${id}b" x="-10%" y="-10%" width="120%" height="130%"><feGaussianBlur stdDeviation="${n(w * 0.011)} ${n(w * 0.02)}"/></filter></defs><g fill="url(#${id})" filter="url(#${id}b)">${many(2, (b) => many(46, (i) => { const x = (i / 45) * w * 1.04 - w * 0.02, foot = h * (0.5 + b * 0.24) + h * 0.075 * Math.sin(i * 0.21 + b * 2.4) + h * 0.03 * Math.sin(i * 0.57), tall = h * (0.22 + r() * 0.26); return `<rect x="${n(x)}" y="${n(foot - tall)}" width="${n(w * 0.028)}" height="${n(tall)}" opacity="${n((0.35 + r() * 0.65) * (b ? 5 : 9)) / 10}"/>` }))}</g>` },
  beams: (w, h, id) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent-line)" stop-opacity=".5"/><stop offset="1" stop-color="var(--accent-line)" stop-opacity="0"/></linearGradient></defs>${many(6, (i) => { const x = w * (0.62 + ((i * 37) % 11) * 0.03), a = w * (0.03 + ((i * 29) % 7) * 0.012), b = w * (0.02 + i * 0.17); return `<path fill="url(#${id})" opacity="${n(0.4 + ((i * 13) % 5) * 0.12)}" d="M${n(x)} -10L${n(x + a)} -10L${n(b + a * 5)} ${h}L${n(b)} ${h}Z"/>` })}`,
  mountains: (w, h) => many(4, (i) => { const r = dice(31 + i), y = h * (0.52 + i * 0.12), a = h * (0.2 - i * 0.03); let d = `M0 ${h}L0 ${n(y)}`; for (let x = 0, up = true; x < w * 1.1; up = !up) { x += w * (0.05 + r() * 0.07); d += `L${n(x)} ${n(up ? y - a * (0.5 + r() * 0.5) : y - a * r() * 0.25)}` } return `<path fill="var(--accent)" opacity="${n(0.2 + i * 0.2)}" d="${d}L${n(w * 1.2)} ${h}Z"/>` }),
  moon: (w, h, id) => `${spots(w, h, id, [['accent', 0.75, 0.74, 0.3, 0.34]])}<circle cx="${n(w * 0.74)}" cy="${n(h * 0.3)}" r="${n(h * 0.13)}" fill="var(--accent-line)" opacity=".8"/><g fill="var(--ground)" opacity=".14">${([[-0.045, -0.03, 0.03], [0.04, 0.045, 0.04], [0.055, -0.05, 0.018], [-0.03, 0.065, 0.016]] as const).map(([x, y, r]) => `<circle cx="${n(w * 0.74 + x * h)}" cy="${n(h * 0.3 + y * h)}" r="${n(r * h)}"/>`).join('')}</g>`,
  waves: (w, h) => `<path fill="none" stroke="var(--accent-line)" stroke-width="1.3" opacity=".6" d="${many(17, (i) => { const y = h * (0.5 + i * 0.033), a = h * (0.012 + i * 0.0026); return `M${Array.from({ length: 41 }, (_, k) => `${n((k / 40) * w)} ${n(y + a * Math.sin(k * 0.52 + i * 0.55) + a * 0.6 * Math.sin(k * 0.21 - i * 0.3))}`).join('L')}` })}"/>`,
  ripples: (w, h) => many(13, (i) => `<ellipse cx="${n(w * 0.3)}" cy="${n(h * 0.86)}" rx="${n(h * (0.08 + i * 0.12))}" ry="${n(h * (0.03 + i * 0.045))}" fill="none" stroke="var(--accent-line)" stroke-width="1.4" opacity="${n((0.75 - i * 0.05) * 10) / 10}"/>`),
  // An aqueduct: two rows of arches in one line each.
  arches: (w, h) => { const s = h * 0.2, top = h * 0.5; return `<g fill="none" stroke="var(--accent-line)" stroke-width="1.4" opacity=".55"><path d="M0 ${n(top)}H${w}M0 ${n(top - s * 0.14)}H${w}M0 ${n(top + s * 0.78)}H${w}M0 ${n(top + s * 0.9)}H${w}"/><path d="${many(Math.ceil(w / (s / 2)) + 1, (i) => { const x = i * (s / 2), q = s * 0.17, y = top + s * 0.36; return `M${n(x - q)} ${n(top + s * 0.78)}V${n(y)}A${n(q)} ${n(q)} 0 0 1 ${n(x + q)} ${n(y)}V${n(top + s * 0.78)}` })}${many(Math.ceil(w / s) + 1, (i) => { const x = i * s, q = s * 0.38, y = top + s * 1.5; return `M${n(x - q)} ${h}V${n(y)}A${n(q)} ${n(q)} 0 0 1 ${n(x + q)} ${n(y)}V${h}` })}"/></g>` },
  // Branches of laurel, rising from below.
  leaves: (w, h) => `<g fill="var(--accent)" opacity=".5">${many(4, (b) => { const x0 = w * (0.1 + b * 0.27), tall = h * (0.42 + ((b * 7) % 4) * 0.09), lean = (b % 2 ? -1 : 1) * w * 0.05; return many(11, (i) => { const t = (i + 1) / 11, x = x0 + lean * t * t, y = h - tall * t, s = h * 0.062 * (1.15 - t * 0.5); return [-1, 1].map((d) => `<path d="M0 0C${n(s * 0.35)} ${n(-s * 0.34)} ${n(s * 0.8)} ${n(-s * 0.3)} ${n(s * 1.15)} 0C${n(s * 0.8)} ${n(s * 0.2)} ${n(s * 0.35)} ${n(s * 0.24)} 0 0Z" transform="translate(${n(x)} ${n(y)}) rotate(${d < 0 ? -142 + t * 20 : -38 - t * 20})"/>`).join('') }) })}</g>`,
  snow: (w, h) => { const r = dice(53); return `<g fill="var(--ink)">${[0.16, 0.26, 0.4].map((o, k) => `<path opacity="${o}" d="${many(Math.round((w * h) / (5200 * (k + 1))), () => { const x = r() * w, y = r() * h, q = 0.8 + k * 0.9 + r() * 0.9; return `M${n(x - q)} ${n(y)}a${n(q)} ${n(q)} 0 1 0 ${n(q * 2)} 0a${n(q)} ${n(q)} 0 1 0 ${n(-q * 2)} 0Z` })}"/>`).join('')}</g>` },
  bubbles: (w, h) => { const r = dice(67); return many(16, (i) => { const q = h * (0.03 + r() * 0.15), x = r() * w, y = h * (0.15 + r() * 0.95); return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(q)}" fill="var(--accent${i % 3 ? '' : '-second'})" opacity="${n(1.2 + r() * 2.6) / 10}"/>` }) },
  // A sheet of facets: three-cornered pieces, each a little lighter or darker than the next.
  shards: (w, h) => {
    const r = dice(83), s = h / 5, cols = Math.ceil(w / s) + 1, at = Array.from({ length: 7 }, (_, y) => Array.from({ length: cols + 1 }, (_, x) => [(x - 0.5) * s + (r() - 0.5) * s * 0.7, (y - 0.5) * s + (r() - 0.5) * s * 0.7] as const))
    const three = (...p: (readonly [number, number])[]): string => `<path fill="var(--accent)" opacity="${n(r() * 5) / 10}" d="M${p.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z"/>`
    return many(6, (y) => many(cols, (x) => { const a = at[y]![x]!, b = at[y]![x + 1]!, c = at[y + 1]![x]!, d = at[y + 1]![x + 1]!; return three(a, b, c) + three(b, d, c) }))
  },
  weave: (w, h) => { const s = 22; let a = '', b = ''; for (let y = 0, j = 0; y < h; y += s, j++) for (let x = 0, i = 0; x < w; x += s, i++) { if ((i + j) % 2) a += `M${x + 3} ${y + s * 0.3}h${s - 6}M${x + 3} ${n(y + s * 0.7)}h${s - 6}`; else b += `M${n(x + s * 0.3)} ${y + 3}v${s - 6}M${n(x + s * 0.7)} ${y + 3}v${s - 6}` } return `<g fill="none" stroke-width="1.6" stroke-linecap="round"><path stroke="var(--accent-line)" opacity=".34" d="${a}"/><path stroke="var(--ink)" opacity=".1" d="${b}"/></g>` },
  // Dots in rows that grow towards one corner.
  dots: (w, h) => { let d = ''; for (let y = 14; y < h; y += 28) for (let x = 14; x < w; x += 28) { const q = 0.7 + 4.6 * Math.max(0, (x / w + y / h) / 2 - 0.25) ** 1.6; d += `M${n(x - q)} ${y}a${n(q)} ${n(q)} 0 1 0 ${n(q * 2)} 0a${n(q)} ${n(q)} 0 1 0 ${n(-q * 2)} 0Z` } return `<path fill="var(--accent-line)" opacity=".5" d="${d}"/>` },
  veil: (w, h, id) => spots(w, h, id, [['accent', 0.75, 0.12, 0.05, 0.5], ['accent-second', 0.7, 0.55, -0.12, 0.42], ['accent', 0.55, 0.98, 0.18, 0.4]]),
  haze: (w, h, id) => spots(w, h, id, [['accent', 0.5, 0.2, 0.9, 0.42], ['accent-second', 0.45, 0.85, 0.25, 0.4], ['accent', 0.3, 0.6, 0.6, 0.34]]),
  hills: (w, h) => many(5, (i) => { const y = h * (0.6 + i * 0.085), a = h * (0.1 - i * 0.008), s = i % 2 ? 1 : -1; return `<path fill="var(--accent)" opacity="${n((0.16 + i * 0.12) * 10) / 10}" d="M0 ${n(y)}C${n(w * 0.22)} ${n(y - a * s)} ${n(w * 0.34)} ${n(y - a * s)} ${n(w * 0.52)} ${n(y)}S${n(w * 0.84)} ${n(y + a * s)} ${w} ${n(y - a * 0.4 * s)}V${h}H0Z"/>` }),
  horizon: (w, h, id) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent-second)"/><stop offset="1" stop-color="var(--accent)"/></linearGradient><clipPath id="${id}c"><rect width="${w}" height="${n(h * 0.74)}"/></clipPath></defs><g clip-path="url(#${id}c)"><circle cx="${n(w * 0.72)}" cy="${n(h * 0.74)}" r="${n(h * 0.3)}" fill="url(#${id})" opacity=".85"/></g>${many(5, (i) => `<rect x="${n(w * (0.5 + i * 0.03))}" y="${n(h * (0.76 + i * 0.035))}" width="${n(w * (0.44 - i * 0.06))}" height="${n(h * 0.006)}" fill="var(--accent)" opacity="${n(0.6 - i * 0.1)}"/>`)}`,
  silk: (w, h) => `<path fill="var(--accent-line)" opacity=".6" d="${many(22, (i) => {
    const t = i / 21, m = 0.6 + 2 * Math.sin(Math.PI * t), b = [w * 0.3, h * (0.42 + t * 0.6)] as const, c = [w * (0.5 + t * 0.1), h * (1.16 - t * 0.72)] as const, from = `${n(-0.04 * w)} ${n(h * (1.02 - t * 0.1))}`
    return `M${from}C${n(b[0])} ${n(b[1])} ${n(c[0])} ${n(c[1])} ${n(w * 1.04)} ${n(h * (0.62 - t * 0.74))}C${n(c[0] + m)} ${n(c[1] + m)} ${n(b[0] + m)} ${n(b[1] + m)} ${from}Z`
  })}"/>`,
  lines: (w, h) => `<path fill="none" stroke="var(--accent-line)" stroke-width="1.2" opacity=".62" d="${many(15, (i) => {
    const r = 0.09 + i * 0.075, all = Array.from({ length: 48 }, (_, k) => { const a = (k / 48) * Math.PI * 2, q = r * h * (1 + 0.16 * Math.sin(a * 3 + i * 0.24) + 0.1 * Math.cos(a * 2 - i * 0.32)); return `${n(w * 0.7 + Math.cos(a) * q * 1.35)} ${n(h * 0.44 + Math.sin(a) * q)}` })
    return `M${all.join('L')}Z`
  })}"/>`,
  grain: (w, h, id) => `<defs><filter id="${id}n" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .55 -.18"/></filter></defs>${spots(w, h, id, [['accent', 0.5, 0.5, 1.22, 0.62]])}<rect width="${w}" height="${h}" filter="url(#${id}n)" opacity=".5"/>`,
  rain: (w, h) => { const r = dice(17); return `<path fill="none" stroke="var(--accent-line)" stroke-width="1" stroke-linecap="round" opacity=".6" d="${many(Math.round((w * h) / 5200), () => { const l = 10 + r() * 26; return `M${n(r() * w * 1.1)} ${n(r() * h)}l${n(-l * 0.32)} ${n(l)}` })}"/>` },
  night: (w, h) => {
    const r = dice(41), middle = (x: number, y: number): boolean => x > w * 0.2 && x < w * 0.86 && y > h * 0.29 && y < h * 0.66
    const dust = many(Math.round((w * h) / 9000), () => { const x = r() * w, y = r() * h, q = 1.2 + r() * 1.8; return middle(x, y) && q > 1.7 ? '' : star(x, y, q, 0.3) })
    let stars = '', lines = ''
    ;([[0.07, 0.15, 5], [0.62, 0.13, 4], [0.3, 0.82, 6], [0.72, 0.85, 3], [0.03, 0.72, 5], [0.36, 0.11, 4]] as const).forEach(([ax, ay, count], d) => {
      const light = 1 - d * 0.13
      let x = w * ax, path = ''
      for (let i = 0; i < count; i++) { const y = h * ay + (r() - 0.5) * h * 0.13, first = d === 0 && i === count - 1; path += `${i ? 'L' : 'M'}${n(x)} ${n(y)}`; stars += `<path fill="var(--${first ? 'accent-line' : 'ink'})" opacity="${n(light)}" d="${star(x, y, first ? 16 : 5 + r() * 7 * light)}"/>`; x += w * (0.035 + r() * 0.032) }
      lines += `<path d="${path}" opacity="${n(light * 3) / 10}"/>`
    })
    return `<path fill="var(--ink)" opacity=".22" d="${dust}"/><g fill="none" stroke="var(--ink)" stroke-width=".8">${lines}</g>${stars}`
  },
  rings: (w, h) => `<path fill="var(--accent-line)" opacity=".55" d="${many(9, (i) => {
    const R = h * (0.3 + i * 0.14), a = -Math.PI * (0.96 - ((i * 37) % 10) * 0.02), b = a + Math.PI * (0.5 + ((i * 53) % 10) * 0.045), m = 1.6 + ((i * 29) % 7) * 0.4, p = (g: number): string => `${n(w * 0.8 + Math.cos(g) * R)} ${n(h * 1.05 + Math.sin(g) * R)}`, big = b - a > Math.PI ? 1 : 0
    return `M${p(a)}A${n(R)} ${n(R)} 0 ${big} 1 ${p(b)}A${n(R + m)} ${n(R + m * 0.2)} 0 ${big} 0 ${p(a)}Z`
  })}"/>`,
  marble: (w, h) => {
    let veins = '', fine = ''
    for (let i = 0; i < 9; i++) {
      let x = w * (i / 8) - w * 0.12, y = -10, line = `M${n(x)} ${n(y)}C${n(x)} ${n(y + 10)} ${n(x + 10)} ${n(y + 20)} ${n(x + 12)} ${n(y + 26)}`
      for (let k = 0; k < 8; k++) { x += w * (0.045 + ((i * 7 + k * 13) % 9) * 0.006) * ((i + k) % 4 === 0 ? -0.5 : 1); y += h / 8; line += `S${n(x - 14)} ${n(y - h / 22)} ${n(x)} ${n(y)}` }
      if (i % 3) fine += line; else veins += line
    }
    return `<g fill="none" stroke-linecap="round"><path stroke="var(--ink)" stroke-width=".7" opacity=".2" d="${fine}"/><path stroke="var(--accent-line)" stroke-width="1.6" opacity=".5" d="${veins}"/></g>`
  },
  mosaic: (w, h) => {
    const r = dice(11), s = 26, bands = ['', '', '', ''], j = (): number => (r() - 0.5) * 4.5
    for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) { const q = r(); bands[q > 0.982 ? 3 : q > 0.72 ? 2 : q > 0.36 ? 1 : 0] += `M${n(x + 2 + j())} ${n(y + 2 + j())}L${n(x + s - 2 + j())} ${n(y + 2 + j())}L${n(x + s - 2 + j())} ${n(y + s - 2 + j())}L${n(x + 2 + j())} ${n(y + s - 2 + j())}Z` }
    return bands.map((d, i) => `<path fill="var(--${i === 3 ? 'accent' : 'ink'})" opacity="${[0.025, 0.045, 0.07, 0.85][i]}" d="${d}"/>`).join('')
  },
  columns: (w, h) => `<path fill="var(--ink)" opacity=".2" d="${many(Math.floor((w - 23) / 46) + 1, (i) => { const x = 23 + i * 46, t = h * (0.04 + ((i * 37) % 11) * 0.026), e = h * (1 - ((i * 53) % 9) * 0.024), m = 1.6 + ((i * 29) % 5) * 0.3, y = n((t + e) / 2); return `M${x} ${n(t)}Q${n(x + m)} ${y} ${x} ${n(e)}Q${n(x - m)} ${y} ${x} ${n(t)}Z` })}"/>`,
  // A ring of light around something dark, cut off at the edge.
  halo: (w, h, id) => `<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(w * 0.76)}" cy="${n(h * 0.86)}" r="${n(h * 0.72)}">${[[0, 0], [0.5, 0], [0.62, 0.1], [0.675, 0.9], [0.7, 0.55], [0.8, 0.2], [1, 0]].map(([at, k]) => `<stop offset="${at}" stop-color="var(--accent${at! > 0.69 ? '' : '-line'})" stop-opacity="${k}"/>`).join('')}</radialGradient></defs><rect width="${w}" height="${h}" fill="url(#${id})"/>`,
  // Banks of cloud, out of focus, thicker towards the ground.
  clouds: (w, h, id) => { const r = dice(29); return `<defs><filter id="${id}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${n(h * 0.045)}"/></filter></defs><g filter="url(#${id})">${many(5, (b) => { const y = h * (0.42 + b * 0.15); return many(9, (i) => { const x = w * ((i + r()) / 8.4 - 0.06), q = h * (0.05 + b * 0.014) * (0.7 + r()); return `<ellipse cx="${n(x)}" cy="${n(y + (r() - 0.5) * h * 0.09)}" rx="${n(q * 2.5)}" ry="${n(q)}" fill="var(--accent${(i + b) % 3 ? '' : '-second'})" opacity="${Math.round((0.14 + b * 0.09) * 100) / 100}"/>` }) })}</g>` },
  // Cloth that hangs in folds: each has a light and a dark side.
  folds: (w, h, id) => { const r = dice(71); let x = -w * 0.02, out = ''; while (x < w) { const q = w * (0.028 + r() * 0.05), lean = w * 0.012 * (r() - 0.5); out += `<path fill="url(#${id})" opacity="${n(0.45 + r() * 0.5)}" d="M${n(x)} 0H${n(x + q)}C${n(x + q + lean)} ${n(h * 0.35)} ${n(x + q - lean)} ${n(h * 0.7)} ${n(x + q)} ${h}H${n(x)}C${n(x - lean)} ${n(h * 0.7)} ${n(x + lean)} ${n(h * 0.35)} ${n(x)} 0Z"/>`; x += q } return `<defs><linearGradient id="${id}"><stop offset="0" stop-color="var(--accent)" stop-opacity=".55"/><stop offset=".3" stop-color="var(--accent)" stop-opacity=".24"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>${out}` },
  // A wall of stones that were fitted without mortar.
  stones: (w, h) => {
    const r = dice(37), rows = 9, s = h / rows; let d = '', fill = ''
    for (let y = 0; y < rows; y++) for (let x = -s * r(); x < w;) { const q = s * (0.9 + r() * 1.3), j = (): number => (r() - 0.5) * s * 0.14, g = 3, one = `M${n(x + g + 5)} ${n(y * s + g + j())}L${n(x + q - g - 5)} ${n(y * s + g + j())}Q${n(x + q - g)} ${n(y * s + g)} ${n(x + q - g + j() * 0.4)} ${n(y * s + s * 0.3)}L${n(x + q - g + j() * 0.4)} ${n(y * s + s - g - 5)}Q${n(x + q - g)} ${n(y * s + s - g)} ${n(x + q - g - 6)} ${n(y * s + s - g + j() * 0.4)}L${n(x + g + 6)} ${n(y * s + s - g + j() * 0.4)}Q${n(x + g)} ${n(y * s + s - g)} ${n(x + g)} ${n(y * s + s * 0.7)}L${n(x + g)} ${n(y * s + g + 6)}Z`; if (r() > 0.72) fill += one; d += one; x += q }
    return `<path fill="var(--accent)" opacity=".2" d="${fill}"/><path fill="none" stroke="var(--accent-line)" stroke-width="1.1" opacity=".38" d="${d}"/>`
  },
  // The inside of a dome with an opening in the middle, as in the Pantheon: rings of sunken fields that grow towards the edge.
  dome: (w, h, id) => {
    const cx = w * 0.7, cy = h * 0.64, count = 28, at = (r: number, t: number): string => `${n(cx + r * Math.cos(t))} ${n(cy + r * Math.sin(t))}`, field = (a: number, b: number, j: number, gap: number): string => { const q = (Math.PI * 2) / count, s = j * q + q * gap, e = (j + 1) * q - q * gap; return `M${at(a, s)}A${n(a)} ${n(a)} 0 0 1 ${at(a, e)}L${at(b, e)}A${n(b)} ${n(b)} 0 0 0 ${at(b, s)}Z` }
    let r = h * 0.15
    return `${spots(w, h, id, [['accent', 0.8, 0.7, 0.64, 0.1]])}<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(h * 0.12)}" fill="none" stroke="var(--accent-line)" stroke-width="1.4" opacity=".7"/>${many(7, (i) => { const wide = h * 0.075 * 1.3 ** i, a = r, b = r + wide; r = b + wide * 0.16; return `<path fill="var(--accent)" fill-opacity="${n(0.34 - i * 0.04)}" stroke="var(--accent-line)" stroke-width="1.1" stroke-opacity="${n(0.7 - i * 0.07)}" d="${many(count, (j) => field(a, b, j, 0.08) + field(a + wide * 0.16, b - wide * 0.16, j, 0.19))}"/>` })}`
  },
  // The endless line of Greek and Roman floors.
  meander: (w, h) => many(3, (b) => { const s = h * (0.014 + b * 0.007), y = h * (0.5 + b * 0.155 + b * b * 0.02); return `<path fill="none" stroke="var(--accent-line)" stroke-width="${n(1.1 + b * 0.5)}" opacity="${n(0.4 + b * 0.25)}" d="M0 ${n(y + s * 5)}${many(Math.ceil(w / (s * 6)) + 1, (i) => { const x = i * s * 6; return ([[0, 0], [5, 0], [5, 4], [2, 4], [2, 2], [3, 2], [3, 3], [4, 3], [4, 1], [1, 1], [1, 5], [6, 5]] as const).map(([a, c]) => `L${n(x + a * s)} ${n(y + c * s)}`).join('') })}M0 ${n(y - s * 1.4)}H${w}M0 ${n(y + s * 6.4)}H${w}"/>` }),
  labyrinth: (w, h) => {
    const r = dice(41), cx = w * 0.72, cy = h * 0.62, s = h * 0.055, at = (a: number, t: number): string => `${n(cx + a * Math.cos(t))} ${n(cy + a * Math.sin(t))}`
    return `<path fill="none" stroke="var(--accent-line)" stroke-width="1.9" stroke-linecap="round" opacity=".85" d="${many(12, (i) => { const a = s * (i + 1), gap = Math.min(0.9, (s * 1.1) / a), t = r() * Math.PI * 2, e = t + Math.PI * 2 - gap, walls = Math.floor(1 + i / 3); return `M${at(a, t)}A${n(a)} ${n(a)} 0 1 1 ${at(a, e)}${many(walls, (k) => { const u = t + gap * 0.4 + (k + 0.35 + r() * 0.4) * ((Math.PI * 2 - gap) / walls); return i < 11 ? `M${at(a, u)}L${at(a + s, u)}` : '' })}` })}"/>`
  },
  // Round arches that cross each other, and so make pointed ones: the windows of a cathedral.
  tracery: (w, h) => { const s = h * 0.24, y = h * 0.66, c = Math.ceil(w / s) + 2, arcs = (r: number): string => many(c, (i) => `M${n((i - 1) * s - r)} ${n(y)}A${n(r)} ${n(r)} 0 0 1 ${n((i - 1) * s + r)} ${n(y)}`); return `<g fill="none" stroke="var(--accent-line)"><path stroke-width="1.9" opacity=".85" d="${arcs(s)}${many(c, (i) => `M${n((i - 1) * s)} ${n(y)}V${h}`)}"/><path stroke-width="1.1" opacity=".5" d="${arcs(s * 0.93)}${many(c, (i) => `M${n((i - 0.93) * s)} ${n(y)}V${h}M${n((i - 1.07) * s)} ${n(y)}V${h}`)}"/><path stroke-width="1.4" opacity=".65" d="${many(c, (i) => { const x = (i - 0.5) * s, q = s * 0.13; return many(4, (k) => { const a = k * (Math.PI / 2), px = x + Math.cos(a) * q * 0.72, py = y - s * 0.32 + Math.sin(a) * q * 0.72; return `M${n(px - q * 0.72)} ${n(py)}a${n(q * 0.72)} ${n(q * 0.72)} 0 1 0 ${n(q * 1.44)} 0a${n(q * 0.72)} ${n(q * 0.72)} 0 1 0 ${n(-q * 1.44)} 0` }) })}"/></g>` },
  lanterns: (w, h, id) => {
    const r = dice(63)
    return `<defs><radialGradient id="${id}"><stop offset="0" stop-color="var(--accent-line)" stop-opacity=".75"/><stop offset=".3" stop-color="var(--accent)" stop-opacity=".42"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></radialGradient></defs>${many(16, (i) => { const x = w * ((i + 0.2 + r() * 0.6) / 16), y = h * (0.1 + r() ** 1.3 * 0.72), s = h * (0.016 + r() * 0.02); return `<path stroke="var(--accent-line)" stroke-width="1" opacity=".28" d="M${n(x)} 0V${n(y - s * 1.2)}"/><circle cx="${n(x)}" cy="${n(y)}" r="${n(s * 5)}" fill="url(#${id})"/><path fill="var(--accent-line)" opacity=".85" d="M${n(x - s * 0.5)} ${n(y - s * 1.2)}h${n(s)}q${n(s * 0.9)} ${n(s * 1.2)} 0 ${n(s * 2.4)}h${n(-s)}q${n(-s * 0.9)} ${n(-s * 1.2)} 0 ${n(-s * 2.4)}Z"/>` })}`
  },
  pines: (w, h) => many(4, (i) => { const r = dice(17 + i), y = h * (0.72 + i * 0.09), step = w * (0.022 + i * 0.008); let d = `M0 ${h}V${n(y)}H${w}V${h}Z`; for (let x = -step; x < w + step; x += step * (0.55 + r() * 0.6)) { const tall = h * (0.13 + i * 0.035) * (0.6 + r() * 0.65), half = tall * 0.2; d += many(4, (k) => { const top = y - tall + k * tall * 0.2, low = y - tall + (k + 1) * tall * 0.27 + tall * 0.03, a = half * (0.4 + k * 0.2); return `M${n(x)} ${n(top)}L${n(x + a)} ${n(low)}H${n(x - a)}Z` }) + `M${n(x - half)} ${n(y + 1)}L${n(x)} ${n(y - tall * 0.4)}L${n(x + half)} ${n(y + 1)}Z` } return `<path fill="var(--accent)" opacity="${n(0.2 + i * 0.2)}" d="${d}"/>` }),
  strata: (w, h) => { const r = dice(29); let y = h * 0.42; return many(13, (i) => { const wide = h * (0.02 + r() * 0.085), a = h * 0.022, p = r() * 6, line = (at: number, q: number): string => Array.from({ length: 25 }, (_, k) => `${n((k / 24) * w)} ${n(at - (k / 24) * h * 0.2 + a * Math.sin(k * 0.42 + q) + a * 0.4 * Math.sin(k * 1.13 + q))}`).join('L'), top = line(y, p), low = line(y + wide, p + 0.35).split('L').reverse().join('L'); y += wide * 1.04; return `<path fill="var(--${i % 3 === 1 ? 'accent-second' : i % 4 === 3 ? 'accent-line' : 'accent'})" opacity="${n((0.22 + Math.min(0.5, i * 0.05)) * 10) / 10}" d="M${top}L${low}Z"/>` }) },
  // One stroke of a wide brush: every hair of it draws a line of its own, and some of them run dry.
  brush: (w, h) => { const r = dice(53); return `<g fill="none" stroke-linecap="round">${many(90, (i) => { const t = i / 89 - 0.5, off = t * h * 0.34, from = r() * 0.05, to = 1 - r() ** 2 * 0.42, p = (u: number): string => `${n(w * (-0.04 + u * 1.02) - off * 0.25)} ${n(h * (0.8 - 0.36 * Math.sin(u * 2.5 - 0.35)) + off * (0.5 + 0.7 * u))}`, steps = 26; return `<path stroke="var(--accent${i % 5 === 2 ? '-line' : ''})" stroke-width="${n(1 + r() * 3.4)}" opacity="${n((0.15 + r() * 0.5) * 10) / 10}" d="M${Array.from({ length: steps }, (_, k) => p(from + (to - from) * (k / (steps - 1)))).join('L')}"/>` })}</g>` },
  opal: (w, h, id) => spots(w, h, id, [['accent', 0.7, 0.06, 0.2, 0.34], ['accent-second', 0.62, 0.36, 0.95, 0.38], ['accent', 0.6, 0.72, 0.08, 0.3], ['accent-second', 0.55, 1, 0.5, 0.32], ['accent', 0.75, 0.86, 1.05, 0.34], ['accent-second', 0.4, 0.2, 0.55, 0.22]]),
  // Chips of stone in a polished floor.
  terrazzo: (w, h) => { const r = dice(77); return many(230, () => { const y = h * (1 - r() ** 1.5), x = r() * w, s = h * (0.006 + r() ** 2 * 0.026), turn = r() * 6.3, sides = 4 + Math.floor(r() * 3), k = r(); return `<path fill="var(--${k < 0.5 ? 'accent' : k < 0.8 ? 'accent-second' : 'accent-line'})" opacity="${n((0.18 + (y / h) * 0.42) * 10) / 10}" d="M${Array.from({ length: sides }, (_, q) => { const a = turn + (q / sides) * 6.283, l = s * (0.6 + r() * 0.65); return `${n(x + Math.cos(a) * l)} ${n(y + Math.sin(a) * l)}` }).join('L')}Z"/>` }) },
  paper: (w, h) => many(6, (i) => { const a = h * (1.12 - i * 0.17), p = i * 1.37; return `<path fill="var(--${i % 2 ? 'accent-second' : 'accent'})" opacity="${n((0.2 + i * 0.09) * 10) / 10}" d="M${w} ${h}L${Array.from({ length: 37 }, (_, k) => { const t = Math.PI + (k / 36) * (Math.PI / 2), l = a * (1 + 0.1 * Math.sin(k * 0.36 + p) + 0.055 * Math.sin(k * 0.81 - p)); return `${n(w + Math.cos(t) * l * 1.45)} ${n(h + Math.sin(t) * l * 0.92)}` }).join('L')}Z"/>` }),
  // Rows of round scales, as on the floors of Roman baths.
  scales: (w, h) => { const s = h / 11; let far = '', near = ''; for (let y = 0, j = 0; y < h + s; y += s / 2, j++) for (let x = j % 2 ? 0 : -s / 2; x < w + s; x += s) { const a = `M${n(x - s / 2)} ${n(y)}A${n(s / 2)} ${n(s / 2)} 0 0 0 ${n(x + s / 2)} ${n(y)}`; if (y > h * 0.55) near += a; else far += a } return `<g fill="none" stroke="var(--accent-line)" stroke-width="1.2"><path opacity=".2" d="${far}"/><path opacity=".5" d="${near}"/></g>` },
  // Tall grass at the water, a little bent by the wind.
  reeds: (w, h) => { const r = dice(59); return [0.22, 0.36, 0.55].map((o, k) => `<path fill="var(--accent)" opacity="${o}" d="${many(Math.round(w / (15 + k * 5)), () => { const x = r() * w * 1.05 - w * 0.03, tall = h * (0.26 + r() * 0.42 - k * 0.07), lean = tall * (0.1 + r() * 0.28), q = 1.6 + k * 0.9; return `M${n(x - q)} ${h}Q${n(x)} ${n(h - tall * 0.6)} ${n(x + lean)} ${n(h - tall)}Q${n(x + q + lean * 0.16)} ${n(h - tall * 0.55)} ${n(x + q)} ${h}Z` })}"/>`).join('') },
  // The two flames of the logo, large, at the lower right.
  flame: (w, h) => { const k = (h / 1250) * 1.5; return `<g fill="var(--accent)" transform="translate(${n(w - 830 * k)} ${n(h - 1130 * k)}) scale(${Math.round(k * 1000) / 1000})"><path opacity=".5" d="M679 24C742 112 790 214 789 322C787 424 716 516 604 588C500 656 414 668 324 714C204 776 98 884 76 990C62 1088 104 1186 168 1258C98 1196 58 1112 56 1030C54 884 134 730 240 640C274 610 308 580 335 548C314 594 284 634 262 680C340 604 430 588 512 552C628 500 720 396 731 262C735 178 716 100 679 24Z"/><path opacity=".26" d="M860 214C884 330 880 432 806 520C726 612 590 640 470 665C590 622 716 530 766 380C776 436 766 468 745 500C824 450 868 356 860 214Z"/></g>` },
}
/** Drawn for a wide window or for a tall one like a phone. The rest is cut off at the edges, never stretched. */
export const SIZES: Record<'wide' | 'tall' | 'small', [number, number]> = { wide: [1600, 1000], tall: [900, 1700], small: [480, 300] }
const drawn = new Map<string, string>(), NAME = '__name__'
export function wallDrawing(art: ArtId, size: keyof typeof SIZES, id: string): string {
  if (art === 'none' || art === 'picture') return ''
  // Two pieces of a page may not share the name of a gradient, so each gets its name put in. What is kept has a
  // place for it: kept by the name, every visit of a page would add all its drawings again.
  const key = `${art} ${size}`
  let made = drawn.get(key)
  if (made === undefined) drawn.set(key, made = DRAW[art](...SIZES[size], NAME))
  return made.replaceAll(NAME, id)
}
