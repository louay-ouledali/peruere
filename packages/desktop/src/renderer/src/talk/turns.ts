/** How a string swings: so many bellies, how fast, how far, and where it begins. The finer ones only join in when it is louder, as on a real string. */
const SWINGS = [[9, 5.1, 0.7, 0], [13, 7.3, 1, 1.7], [17, 9.7, 0.9, 0.6], [22, 12.4, 0.62, 2.9], [29, 16.1, 0.42, 4.1], [37, 20.3, 0.28, 5.2]] as const
/** One round of the ring, in seconds, and where it stands at which part of it. The same as in logo.css. */
export const ROUND = 3.4
const STOPS = [[0.03, 0], [0.22, 90], [0.28, 90], [0.47, 0], [0.53, 0], [0.72, -90], [0.78, -90], [0.97, 0], [1, 0]] as const

const ease = (x: number): number => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2)
export function turnAt(part: number): number {
  let from = 0, before = 0
  for (const [at, to] of STOPS) { if (part <= at) return before === to ? to : before + (to - before) * ease((part - from) / (at - from)); from = at; before = to }
  return 0
}
/** How far a string is from its place, from star (0) to star (1). It never moves at the ends. */
export function swing(at: number, time: number, loud: number, side: number): number {
  let sum = 0
  SWINGS.forEach(([bellies, speed, far, begin], i) => { sum += Math.sin(bellies * Math.PI * at) * Math.sin(time * speed + begin + side * 0.8) * far * Math.min(1, Math.max(0, loud * 2.4 - i * 0.22)) })
  return sum * Math.sin(Math.PI * at) ** 1.5
}
