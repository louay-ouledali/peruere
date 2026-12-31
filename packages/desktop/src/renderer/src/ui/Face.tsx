import type { ReactNode } from 'react'

const COLOURS = ['var(--accent)', 'var(--accent-text)', 'color-mix(in srgb, var(--accent) 45%, var(--ink))', 'color-mix(in srgb, var(--ink) 34%, var(--ground))', 'color-mix(in srgb, var(--accent) 34%, var(--ground))']
/** Numbers that are always the same for the same words. */
function dice(words: string): (n: number) => number {
  let h = 2166136261
  for (const c of words) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return (n) => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) % n }
}
/** The picture of a profile: four tiles, drawn by chance from its own mark, in the colours of the theme. */
export function Face({ of, size = 40 }: { of: string; size?: number }): ReactNode {
  const roll = dice(of), first = roll(COLOURS.length)
  const tile = (x: number, y: number, i: number): ReactNode => {
    const fill = COLOURS[(first + i + roll(2)) % COLOURS.length], shape = roll(5), turn = roll(4) * 90
    return <g key={i} transform={`translate(${x} ${y}) rotate(${turn} 10 10)`} fill={fill}>{shape === 0 ? <path d="M0 0h20A20 20 0 0 1 0 20z" /> : shape === 1 ? <circle cx="10" cy="10" r="8" /> : shape === 2 ? <path d="M0 0h20v20z" /> : shape === 3 ? <path d="M0 0a10 10 0 0 1 20 0v20H0z" /> : <path d="M0 0h20v20A20 20 0 0 1 0 0z" />}</g>
  }
  return <svg className="face" viewBox="0 0 40 40" width={size} height={size} aria-hidden="true"><rect width="40" height="40" fill="var(--fill-2)" />{[[0, 0], [20, 0], [0, 20], [20, 20]].map(([x, y], i) => tile(x!, y!, i))}</svg>
}
