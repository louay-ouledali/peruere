/** The embers of the setup: some 3,400 sparks that take the shape of what a page asks for. A plain canvas, no library. They rest while the window is hidden. */
type Pen = OffscreenCanvasRenderingContext2D
type Effect = 'fire' | 'scan' | 'voice' | 'ripple' | 'stars'
/** `draw` paints in red (the colour of the theme), green (light) and blue (warm). `group` says which part of the figure a point belongs to. */
export interface Figure { w: number; h: number; effect: Effect; wide?: true; draw: (g: Pen) => void; group?: (x: number, y: number) => number }
interface Box { x: number; y: number; w: number; h: number }
interface Ember { x: number; y: number; r: number; k: number; s: number; sx: number; sy: number; tx: number; ty: number; wait: number; long: number; bend: number; lift: number; g: number; vx: number; vy: number; bx: number; by: number }
interface Spark { x: number; y: number; at: number; long: number; v: number; w: number; s: number }
export interface Paints { a: string; b: string; c: string; light: boolean }

const MANY = 3_400, STEP = 2

export class Embers {
  /** How loud it is now, 0 to 1. The voice and the microphone set it. */
  wanted = 0
  /** Which stars are lit. null: all of them. */
  lit: ReadonlySet<number> | null = null
  #paints: Paints = { a: '#e61e3e', b: '#f6f1f1', c: '#ff8a4a', light: false }
  get paints(): Paints { return this.#paints }
  /** Where nothing moves it is painted only for a while after a change, and new colours are one. */
  set paints(p: Paints) { this.#paints = p; this.#since = performance.now() }
  readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches
  #canvas: HTMLCanvasElement
  #g: CanvasRenderingContext2D
  #place: (f: Figure) => Box
  #all: Ember[] = []
  #sparks: Spark[] = []
  #level = 0
  #mouse: { x: number; y: number } | null = null
  #figure: Figure | null = null
  #since = 0
  #burst = 0
  #mid: Box | null = null
  #big = 1
  #frame = 0
  #off = new AbortController()

  constructor(canvas: HTMLCanvasElement, place: (f: Figure) => Box) {
    this.#canvas = canvas; this.#g = canvas.getContext('2d')!; this.#place = place
    for (let i = 0; i < MANY; i++) this.#all.push({ x: innerWidth * Math.random(), y: innerHeight * (1 + Math.random() * 0.4), r: Math.random(), k: 0, s: 1.1 + Math.random() ** 2 * 1.9, sx: 0, sy: 0, tx: 0, ty: 0, wait: 0, long: 1, bend: 0, lift: 0, g: 0, vx: 0, vy: 0, bx: 0, by: 0 })
    const signal = this.#off.signal
    addEventListener('resize', () => { this.#size(); if (this.#figure) this.take(this.#figure, true) }, { signal })
    addEventListener('pointermove', (e) => { this.#mouse = { x: e.clientX, y: e.clientY } }, { signal })
    document.documentElement.addEventListener('pointerleave', () => { this.#mouse = null }, { signal })
    this.#size(); this.#frame = requestAnimationFrame(this.#loop)
  }
  end(): void { cancelAnimationFrame(this.#frame); this.#off.abort() }
  #size(): void { const d = Math.min(2, devicePixelRatio || 1); this.#canvas.width = innerWidth * d; this.#canvas.height = innerHeight * d }

  take(figure: Figure, quick = false): void {
    this.#figure = figure; this.#since = performance.now(); this.#burst = 0
    const { w, h } = figure, g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!, points: [number, number, number][] = []
    figure.draw(g)
    const px = g.getImageData(0, 0, w, h).data
    for (let y = 0; y < h; y += STEP) for (let x = 0; x < w; x += STEP) {
      const i = (y * w + x) * 4, red = px[i]!, green = px[i + 1]!, blue = px[i + 2]!
      if (px[i + 3]! > 110) points.push([x, y, red > green && red > blue ? 0 : green >= blue ? 1 : 2])
    }
    if (!points.length) return
    for (let i = points.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [points[i], points[j]] = [points[j]!, points[i]!] }
    const box = this.#place(figure), s = Math.min(box.w / w, box.h / h), ox = box.x + (box.w - w * s) / 2, oy = box.y + (box.h - h * s) / 2
    const to = Array.from({ length: MANY }, (_, i) => { const [x, y, k] = points[i % points.length]!; return { x: ox + (x + Math.random() * STEP) * s, y: oy + (y + Math.random() * STEP) * s, k, g: figure.group?.(x, y) ?? 0 } })
    // Neighbours stay neighbours, so the cloud flows from one figure into the next.
    const across = (a: { x: number; y: number }, b: { x: number; y: number }): number => a.x - b.x + (a.y - b.y) * 0.25
    to.sort(across); this.#all.sort(across)
    this.#big = Math.max(0.85, Math.min(1.7, (s * w) / 340)); this.#mid = { x: box.x + box.w / 2, y: box.y + box.h / 2, w: w * s, h: h * s }
    const now = performance.now()
    this.#all.forEach((p, i) => { const t = to[i]!; Object.assign(p, { sx: p.x, sy: p.y, tx: t.x, ty: t.y, k: t.k, g: t.g, wait: now + Math.random() * (quick ? 90 : 420), long: quick ? 420 : 900 + p.r * 500, bend: (p.r - 0.5) * (quick ? 30 : 190), lift: quick ? 8 : 60 + p.r * 130 }) })
  }
  /** Everything flies up: the end of the setup. */
  fly(): void {
    const m = this.#mid; if (!m) return
    this.#burst = performance.now(); for (const p of this.#all) { p.vx = (p.x - m.x) * (0.8 + Math.random() * 1.6); p.vy = -120 - Math.random() * 640; p.bx = p.x; p.by = p.y }
  }
  /** One spark from the edge of a button. */
  spit(x: number, y: number, r: number): void {
    if (this.still || this.#sparks.length > 140) return
    const a = Math.random() * Math.PI * 2; this.#sparks.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, at: performance.now(), long: 500 + Math.random() * 800, v: 40 + Math.random() * 90, w: Math.random() * 6, s: 1.4 + Math.random() * 2 })
  }

  #loop = (now: number): void => {
    this.#frame = requestAnimationFrame(this.#loop)
    if (document.hidden || (this.still && now - this.#since > 1_800 && !this.#burst)) return
    const g = this.#g, t = now / 1_000, d = Math.min(2, devicePixelRatio || 1), m = this.#mid
    this.#level += (this.wanted - this.#level) * 0.22
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight); if (!m) return
    g.globalCompositeOperation = this.paints.light ? 'source-over' : 'lighter'
    for (const k of [0, 1, 2]) {
      g.fillStyle = k === 0 ? this.paints.a : k === 1 ? this.paints.b : this.paints.c
      for (const p of this.#all) if (p.k === k) this.#ember(g, p, now, t, m)
    }
    if (!this.still) this.#rise(g, now, t)
    g.globalAlpha = 1
  }
  #ember(g: CanvasRenderingContext2D, p: Ember, now: number, t: number, m: Box): void {
    let x: number, y: number, a: number
    if (this.#burst) {
      const q = (now - this.#burst) / 1_000; a = 1 - q / 0.95; if (a <= 0) return
      x = p.bx + p.vx * q; y = p.by + p.vy * q + 260 * q * q
    } else {
      const q = this.still ? 1 : Math.max(0, Math.min(1, (now - p.wait) / p.long)), e = q < 0.5 ? 4 * q * q * q : 1 - (-2 * q + 2) ** 3 / 2, arc = Math.sin(e * Math.PI)
      x = p.sx + (p.tx - p.sx) * e + arc * p.bend; y = p.sy + (p.ty - p.sy) * e - arc * p.lift
      if (q < 1) a = 0.55 + 0.45 * Math.sin(p.r * 30 + t * 14)
      else {
        [x, y, a] = this.#alive(p, x, y, t, m)
        if (this.#mouse) { const mx = x - this.#mouse.x, my = y - this.#mouse.y, r2 = mx * mx + my * my; if (r2 < 4_900) { const r = Math.sqrt(r2) || 1, push = (70 - r) * 0.42; x += (mx / r) * push; y += (my / r) * push } }
      }
      p.x = x; p.y = y
    }
    const s = p.s * this.#big; g.globalAlpha = Math.min(1, Math.max(0.05, a)); g.fillRect(x - s / 2, y - s / 2, s, s)
  }
  /** What a figure does once it stands. */
  #alive(p: Ember, x: number, y: number, t: number, m: Box): [number, number, number] {
    const dx = x - m.x, dy = y - m.y
    switch (this.#figure!.effect) {
      case 'fire': return [x + Math.sin(t * 1.3 + p.r * 40) * 0.7, y + Math.cos(t * 1.1 + p.r * 30) * 0.7, 0.78 + 0.3 * Math.sin(t * 2.1 - y * 0.022 + p.r * 5)]
      case 'scan': { const band = ((((performance.now() - this.#since) / 1_000) * 0.55) % 1.35) * (m.h + 60) - 30, far = Math.abs(dy + m.h / 2 - band); return [x, y, 0.6 + 0.6 * Math.max(0, 1 - far / 40) + 0.1 * Math.sin(t * 6 + p.r * 40)] }
      case 'voice': { const beat = 0.24 + this.#level * (0.45 + 0.75 * Math.abs(Math.sin(t * 7.3 + p.g * 1.7) * Math.cos(t * 4.1 + p.g * 0.9))) + 0.05 * Math.sin(t * 1.6 + p.g * 0.5); return [x, m.y + dy * Math.min(1.08, beat), 0.7 + 0.3 * Math.sin(t * 3 + p.r * 20)] }
      case 'ripple': { const r = Math.hypot(dx, dy) || 1, wave = Math.sin(r * 0.05 - t * (2.6 + this.#level * 5)), push = wave * (1.4 + this.#level * 8) * (p.g ? 1 : 0.15); return [x + (dx / r) * push, y + (dy / r) * push, p.g ? 0.45 + 0.55 * Math.max(0, wave) : 0.85 + 0.15 * Math.sin(t * 2 + p.r * 9)] }
      case 'stars': { const on = !this.lit || !p.g || this.lit.has(p.g), sway = p.g ? 3 : 0; return [x + Math.sin(t * 0.9 + p.g * 2.1) * sway, y + Math.cos(t * 0.8 + p.g * 1.7) * sway, on ? 0.7 + 0.3 * Math.sin(t * 2.4 + p.g * 2 + p.r) : 0.16] }
    }
  }
  /** Loose sparks that leave the figure and go out. */
  #rise(g: CanvasRenderingContext2D, now: number, t: number): void {
    if (this.#sparks.length < 46 && !this.#burst && Math.random() < 0.32) { const p = this.#all[Math.floor(Math.random() * MANY)]!; this.#sparks.push({ x: p.x, y: p.y, at: now, long: 1_300 + Math.random() * 2_200, v: 24 + Math.random() * 60, w: Math.random() * 6, s: 1 + Math.random() * 1.8 }) }
    g.fillStyle = this.paints.c
    this.#sparks = this.#sparks.filter((s) => { const q = (now - s.at) / s.long; if (q >= 1) return false; g.globalAlpha = Math.max(0, 1 - q) * 0.85; g.fillRect(s.x + Math.sin(t * 1.7 + s.w) * 14 * q, s.y - (s.v * q * s.long) / 1_000, s.s, s.s); return true })
  }
}

const RED = '#f00', LIGHT = '#0f0', WARM = '#00f'
function star(g: Pen, x: number, y: number, r: number): void {
  g.beginPath(); g.moveTo(x, y - r)
  for (let i = 0; i < 4; i++) { const b = (i * Math.PI) / 2 - Math.PI / 4, c = (i * Math.PI) / 2; g.quadraticCurveTo(x + Math.cos(b) * r * 0.16, y + Math.sin(b) * r * 0.16, x + Math.cos(c) * r, y + Math.sin(c) * r) }
  g.fill()
}
function line(g: Pen, x1: number, y1: number, x2: number, y2: number): void { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke() }
const STARS: [number, number, number][] = [[200, 200, 78], [82, 96, 40], [322, 104, 46], [92, 312, 44], [318, 302, 36]]
/** The parts of the logo, by what they are made of. */
const paintOf = (fill: string): string => (/pl/.test(fill) ? LIGHT : /ps/.test(fill) ? WARM : RED)

export const logo = (svg: string): Figure => {
  const parts = [...svg.slice(svg.lastIndexOf('</g>')).matchAll(/<path fill="([^"]+)" d="([^"]+)"/g)].map(([, fill, d]) => [paintOf(fill!), d!] as const)
  return { w: 340, h: 400, effect: 'fire', draw: (g) => { g.setTransform(0.2353, 0, 0, 0.2353, 51, 2); for (const [paint, d] of parts) { g.fillStyle = paint; g.fill(new Path2D(d)) } } }
}
/** Whether the embers can still write it so that it can be read. A longer name leaves the logo standing. */
export function readable(text: string): boolean {
  const g = document.createElement('canvas').getContext('2d')!
  g.font = '600 44px "Outfit Variable", "Segoe UI", sans-serif'
  return g.measureText(text).width <= 610
}
export const written = (text: string): Figure => ({ w: 640, h: 230, effect: 'fire', wide: true, draw: (g) => {
  let size = 190; const font = (): void => { g.font = `600 ${size}px "Outfit Variable", "Segoe UI", sans-serif` }
  font(); while (g.measureText(text).width > 610 && size > 26) { size -= 4; font() }
  const paint = g.createLinearGradient(0, 20, 0, 210); paint.addColorStop(0.35, LIGHT); paint.addColorStop(0.6, RED)
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = paint; g.fillText(text, 320, 118)
} })
/** Day and night in one sun. */
export const LOOK: Figure = { w: 400, h: 400, effect: 'fire', draw: (g) => {
  g.fillStyle = RED; g.beginPath(); g.arc(200, 200, 92, Math.PI / 2, Math.PI * 1.5); g.fill()
  g.strokeStyle = LIGHT; g.lineWidth = 9; g.beginPath(); g.arc(200, 200, 88, -Math.PI / 2, Math.PI / 2); g.stroke()
  g.lineCap = 'round'; g.lineWidth = 13
  for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6 + Math.PI / 12, l = i % 2 ? 176 : 158; g.strokeStyle = Math.cos(a) < 0 ? RED : LIGHT; line(g, 200 + Math.cos(a) * 124, 200 + Math.sin(a) * 124, 200 + Math.cos(a) * l, 200 + Math.sin(a) * l) }
} }
export const CHIP: Figure = { w: 400, h: 400, effect: 'scan', draw: (g) => {
  g.lineWidth = 12; g.strokeStyle = LIGHT; g.beginPath(); g.roundRect(96, 96, 208, 208, 26); g.stroke()
  g.lineWidth = 8; g.lineCap = 'round'
  for (let i = 0; i < 5; i++) { const q = 128 + i * 36; g.strokeStyle = i % 2 ? LIGHT : RED; line(g, q, 90, q, 52); line(g, q, 310, q, 348); line(g, 90, q, 52, q); line(g, 310, q, 348, q) }
  g.fillStyle = RED; star(g, 200, 200, 74)
} }
/** One star for each model that is offered, and the app in the middle. */
export const SKY: Figure = { w: 400, h: 400, effect: 'stars',
  group: (x, y) => { let near = 0, best = Infinity; STARS.forEach(([a, b, r], i) => { const d = Math.hypot(x - a, y - b) - r; if (d < best) { best = d; near = i } }); return best < 4 ? near : 0 },
  draw: (g) => {
    g.strokeStyle = WARM; g.lineWidth = 3.4; for (const [x, y] of STARS.slice(1)) line(g, 200, 200, x, y)
    STARS.forEach(([x, y, r], i) => { g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(x, y, r * 0.7, 0, 7); g.fill(); g.globalCompositeOperation = 'source-over'; g.fillStyle = i ? RED : LIGHT; star(g, x, y, r) })
  } }
export const VOICE: Figure = { w: 420, h: 340, effect: 'voice', group: (x) => Math.floor(x / 28), draw: (g) => { for (let i = 0; i < 15; i++) { const h = 60 + 250 * Math.sin(((i + 0.5) / 15) * Math.PI) ** 1.4; g.fillStyle = i % 3 === 1 ? LIGHT : RED; g.beginPath(); g.roundRect(i * 28 + 7, 170 - h / 2, 14, h, 7); g.fill() } } }
export const CALL: Figure = { w: 400, h: 400, effect: 'ripple', group: (x, y) => (Math.hypot(x - 200, y - 200) > 84 ? 1 : 0), draw: (g) => {
  g.fillStyle = LIGHT; star(g, 200, 200, 80); g.lineCap = 'round';
  [112, 148, 184].forEach((r, i) => { g.lineWidth = 9 - i * 1.6; g.strokeStyle = i === 1 ? WARM : RED; for (const a of [-0.62, Math.PI - 0.62]) { g.beginPath(); g.arc(200, 200, r, a, a + 1.24); g.stroke() } })
} }
