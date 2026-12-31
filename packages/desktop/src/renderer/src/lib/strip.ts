/**
 * Words on a strip without an end. They stand in a row with the same room between them, and after the last one the first comes again.
 * A place is a number: 2 is the middle of the third word, 2.5 is halfway to the next. It may grow without a limit in both directions.
 */
export interface Strip { /** From one round to the next, in pixels. */ long: number; /** How far the middle of a word is from the beginning. */ middle: (i: number) => number; where: (place: number) => number; back: (x: number) => number; /** The shortest way around, in words. */ near: (steps: number) => number; /** How far a word stands from the middle of the window when the strip is at this place. */ from: (i: number, place: number) => number }

export function strip(wide: number[], gap: number): Strip {
  const n = wide.length, long = wide.reduce((a, b) => a + b + gap, 0)
  const middle = (i: number): number => {
    const turns = Math.floor(i / n), k = i - turns * n
    let x = turns * long
    for (let j = 0; j < k; j++) x += wide[j]! + gap
    return x + wide[k]! / 2
  }
  const where = (place: number): number => { const a = Math.floor(place); return middle(a) + (middle(a + 1) - middle(a)) * (place - a) }
  const back = (x: number): number => { let a = Math.floor(x / long) * n - 1; while (middle(a + 1) <= x) a++; return a + (x - middle(a)) / (middle(a + 1) - middle(a)) }
  const near = (steps: number): number => { const d = ((steps % n) + n) % n; return d > n / 2 ? d - n : d }
  const from = (i: number, place: number): number => { const d = middle(i) - where(place); return d - Math.round(d / long) * long }
  return { long, middle, where, back, near, from }
}
