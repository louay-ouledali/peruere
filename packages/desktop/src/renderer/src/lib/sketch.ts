/** A drawing as strokes. `c`: the colour, or RUBBER; `w`: the width; `p`: x, y and pressure of each point, one after the other. */
export interface Stroke { c: string; w: number; p: number[] }
/** `done` also holds the times the sheet was emptied, so that can be taken back too. */
export interface Sketch { w: number; h: number; done: (Stroke | null)[]; undone: (Stroke | null)[] }
interface Segment { from: [number, number]; by: [number, number]; to: [number, number]; width: number }

export const MOST_STROKES = 5_000
/** Of one stroke. A longer line goes on as a new one. */
export const MOST_POINTS = 5_000
export const RUBBER = 'rubber'
/** Calm ones, light enough to be seen on a dark page too. */
export const INKS = [['Grey', '#5b6472'], ['Red', '#c4564a'], ['Orange', '#c98a2e'], ['Green', '#4f8a5b'], ['Blue', '#3f74b8'], ['Violet', '#8462a8']] as const
export const WIDTHS = [['Fine', 2], ['Middle', 5], ['Broad', 12]] as const

export const empty = (w = 0, h = 0): Sketch => ({ w, h, done: [], undone: [] })
export const strokes = (s: Sketch): Stroke[] => s.done.slice(s.done.lastIndexOf(null) + 1) as Stroke[]
export const canBack = (s: Sketch): boolean => s.done.length > 0
export const canForward = (s: Sketch): boolean => s.undone.length > 0

/** The same sketch when it is full. What was emptied long ago is given up before a new stroke is turned away. */
export function add(s: Sketch, stroke: Stroke): Sketch {
  let done = s.done
  if (done.length >= MOST_STROKES) done = done.slice(done.lastIndexOf(null) + 1)
  return done.length >= MOST_STROKES ? s : { ...s, done: [...done, stroke], undone: [] }
}
export const clear = (s: Sketch): Sketch => (strokes(s).length ? { ...s, done: [...s.done, null], undone: [] } : s)
export const back = (s: Sketch): Sketch => (canBack(s) ? { ...s, done: s.done.slice(0, -1), undone: [...s.undone, s.done.at(-1)!] } : s)
export const forward = (s: Sketch): Sketch => (canForward(s) ? { ...s, done: [...s.done, s.undone.at(-1)!], undone: s.undone.slice(0, -1) } : s)

const round = (n: number): number => Math.round(n * 10) / 10
/** One more point of a stroke. One that hardly moved is left out. */
export function point(p: number[], x: number, y: number, pressure: number): boolean {
  if (p.length >= MOST_POINTS * 3 || (p.length && Math.hypot(x - p[p.length - 3]!, y - p[p.length - 2]!) < 1.5)) return false
  p.push(round(x), round(y), Math.round(Math.min(1, Math.max(0, pressure)) * 100) / 100)
  return true
}

/** How broad a line is where it was pressed so hard. Half is what a mouse and a finger give. */
export const widthAt = (stroke: Pick<Stroke, 'c' | 'w'>, pressure: number): number => (stroke.c === RUBBER ? stroke.w * 4 : stroke.w * (0.4 + 1.2 * pressure))

/** A smooth line: curves from the middle between two points to the next middle, bent towards the point. */
export function segments(stroke: Stroke): Segment[] {
  const { p } = stroke, n = p.length / 3, at = (i: number): [number, number] => [p[i * 3]!, p[i * 3 + 1]!], mid = (i: number): [number, number] => [(at(i)[0] + at(i + 1)[0]) / 2, (at(i)[1] + at(i + 1)[1]) / 2]
  const out: Segment[] = []
  for (let i = 0; i < n; i++) out.push({ from: i ? mid(i - 1) : at(0), by: at(i), to: i < n - 1 ? mid(i) : at(i), width: widthAt(stroke, p[i * 3 + 2]!) })
  return out
}

export type Pen = Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'quadraticCurveTo' | 'stroke' | 'arc' | 'fill' | 'strokeStyle' | 'fillStyle' | 'lineWidth' | 'lineCap'>
/** Draws a stroke, or only its curves from `first` on. */
export function paint(pen: Pen, stroke: Stroke, first = 0): void {
  const colour = stroke.c === RUBBER ? '#ffffff' : stroke.c
  pen.strokeStyle = colour; pen.fillStyle = colour; pen.lineCap = 'round'
  if (stroke.p.length === 3) { pen.beginPath(); pen.arc(stroke.p[0]!, stroke.p[1]!, widthAt(stroke, stroke.p[2]!) / 2, 0, Math.PI * 2); return pen.fill() }
  for (const s of segments(stroke).slice(first)) { pen.lineWidth = s.width; pen.beginPath(); pen.moveTo(...s.from); pen.quadraticCurveTo(...s.by, ...s.to); pen.stroke() }
}

export const toJSON = (s: Sketch): string => JSON.stringify({ w: Math.round(s.w), h: Math.round(s.h), strokes: strokes(s) })
/** What can't be read is an empty sheet. What is wrong in it is left out. */
export function fromJSON(text: string | undefined): Sketch {
  try {
    const v = JSON.parse(text ?? '') as { w?: unknown; h?: unknown; strokes?: unknown }
    const size = (n: unknown): number => (typeof n === 'number' && n > 0 ? Math.min(n, 8_000) : 0)
    const good = (x: Partial<Stroke> | null): boolean => !!x && (x.c === RUBBER || INKS.some(([, ink]) => ink === x.c)) && typeof x.w === 'number' && x.w > 0 && x.w <= 100 && Array.isArray(x.p) && x.p.length > 0 && x.p.length % 3 === 0 && x.p.length <= MOST_POINTS * 3 && x.p.every((n) => Number.isFinite(n))
    return { ...empty(size(v.w), size(v.h)), done: (Array.isArray(v.strokes) ? (v.strokes as Stroke[]) : []).filter(good).slice(0, MOST_STROKES) }
  } catch { return empty() }
}
