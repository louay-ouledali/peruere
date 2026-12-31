/** Where the face of a bot stands on the screens. Everything in the units of the desktop, which already take the scaling of each screen into account. */
export interface Area { x: number; y: number; width: number; height: number }
export interface Display { id: number; area: Area }
export type Edge = 'left' | 'right' | 'top' | 'bottom'
/** On which edge, and how far along it, from 0 to 1. So it holds when the screen or its scaling changes. */
export interface Spot { edge: Edge; at: number }
export interface Kept { out: string | null; screen: number | null; spots: Record<string, Spot> }
export const FACE = 72
/** The window around the face, with room for what opens beside it. */
export const BOX = { width: 400, height: 520 }
const FIRST: Spot = { edge: 'right', at: 0.8 }
const within = (n: number, low: number, high: number): number => Math.min(Math.max(n, low), Math.max(low, high))

/** The screen a point is on, or the nearest one. */
export function screenOf(point: { x: number; y: number }, all: Display[]): Display {
  const far = ({ area: a }: Display): number => Math.hypot(point.x - within(point.x, a.x, a.x + a.width), point.y - within(point.y, a.y, a.y + a.height))
  return [...all].sort((a, b) => far(a) - far(b))[0]!
}
/** The edge nearest to a face that was let go here. */
export function snap(face: { x: number; y: number }, a: Area): Spot {
  const x = within(face.x, a.x, a.x + a.width - FACE), y = within(face.y, a.y, a.y + a.height - FACE)
  const far: [Edge, number][] = [['left', x - a.x], ['right', a.x + a.width - FACE - x], ['top', y - a.y], ['bottom', a.y + a.height - FACE - y]]
  const edge = far.sort((p, q) => p[1] - q[1])[0]![0], side = edge === 'left' || edge === 'right'
  const room = (side ? a.height : a.width) - FACE
  return { edge, at: room > 0 ? (side ? y - a.y : x - a.x) / room : 0 }
}
/** The top left corner of the face. Never outside of the screen. */
export function faceAt({ edge, at }: Spot, a: Area): { x: number; y: number } {
  const t = within(at, 0, 1), across = a.x + Math.round((a.width - FACE) * t), down = a.y + Math.round((a.height - FACE) * t)
  return edge === 'left' ? { x: a.x, y: down } : edge === 'right' ? { x: a.x + a.width - FACE, y: down } : edge === 'top' ? { x: across, y: a.y } : { x: across, y: a.y + a.height - FACE }
}
/** Where it stands now: on the screen it was on, or on the first one when that is gone, at the place remembered for that screen. */
export function place(kept: Pick<Kept, 'screen' | 'spots'>, all: Display[]): { screen: Display; face: { x: number; y: number } } {
  const screen = all.find((d) => d.id === kept.screen) ?? all[0]!
  return { screen, face: faceAt(kept.spots[screen.id] ?? FIRST, screen.area) }
}
/** The window around the face. What opens goes towards the middle of the screen. `face` is where the face is inside the window. */
export function around(face: { x: number; y: number }, a: Area): { window: Area; face: { x: number; y: number }; side: 'left' | 'right'; up: boolean } {
  const width = Math.min(BOX.width, a.width), height = Math.min(BOX.height, a.height)
  const side = face.x + FACE / 2 < a.x + a.width / 2 ? 'left' : 'right', up = face.y + FACE / 2 > a.y + a.height / 2
  const x = within(side === 'left' ? face.x : face.x + FACE - width, a.x, a.x + a.width - width), y = within(up ? face.y + FACE - height : face.y, a.y, a.y + a.height - height)
  return { window: { x, y, width, height }, face: { x: face.x - x, y: face.y - y }, side, up }
}
