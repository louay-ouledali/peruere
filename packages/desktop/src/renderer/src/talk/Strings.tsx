import { useEffect, useRef, type ReactNode } from 'react'
import type { TalkState } from '@app/shared'
import { ROUND, swing, turnAt } from './turns.ts'
import { colour, onLook } from '../lib/look.ts'
import { Drawn } from '../ui/Logo.tsx'

/**
 * The logo while somebody talks. Its ring is two strings here, stretched between the two stars: the voice plucks them in the colour of the theme, the person in white.
 * While the model thinks the ring makes the same quarter turns as everywhere in the app. Everything lies flat, as in the logo.
 */

/** The logo is drawn on 1,700 by 1,700, with the ring at 650 around the middle at 850, 850. */
const BOX = 1_700, MIDDLE = 850, RADIUS = 647
/** The two stars, as in ring.svg, moved so that the middle is at 0, 0. */
const STARS = 'M0-865C4-740 10-674 74-646 12-636 6-604 3-500L-3-500C-6-604-12-636-74-646-10-674-4-740 0-865ZM0 865C-4 740-10 674-74 646-12 636-6 604-3 500L3 500C6 604 12 636 74 646 10 674 4 740 0 865Z'
export function Strings({ size, state, loud, still = false }: { size: number; state: TalkState; loud: () => { voice: number; person: number }; /** For pictures and for people who want less motion. */ still?: boolean }): ReactNode {
  const canvas = useRef<HTMLCanvasElement>(null)
  const now = useRef({ state, loud })
  now.current = { state, loud }
  useEffect(() => {
    const c = canvas.current!, g = c.getContext('2d')!, stars = new Path2D(STARS)
    const calm = still || matchMedia('(prefers-reduced-motion: reduce)').matches
    const read = (): string[] => [colour('accent-line'), colour('accent-up'), colour('ink')]
    let [bright, usual, ink] = read()
    const fresh = onLook(() => { [bright, usual, ink] = read() })
    const sharp = Math.min(3, devicePixelRatio || 1)
    c.width = c.height = Math.round(size * sharp)
    // What is drawn follows what is meant a little later, so nothing ever jumps.
    let voice = 0, person = 0, red = 0, part = 0, last = performance.now(), frame = 0
    // On small sizes the line needs more weight, or it would vanish.
    const thick = Math.max(9, 1.15 * BOX / size), far = size < 80 ? 84 : 48
    const string = (side: number, time: number, strength: number, reach: number, weight: number, inside: number): void => {
      const steps = size < 80 ? 90 : 260, out: [number, number][] = [], back: [number, number][] = []
      for (let i = 0; i <= steps; i++) {
        const at = i / steps, angle = -Math.PI / 2 + side * Math.PI * at, w = weight * Math.sin(Math.PI * at) ** 0.7 / 2
        const r = RADIUS - inside * Math.sin(Math.PI * at) ** 0.5 + (reach ? swing(at, time, strength, side) * reach * Math.min(1, strength * 1.6) : 0)
        out.push([Math.cos(angle) * (r + w), Math.sin(angle) * (r + w)]); back.unshift([Math.cos(angle) * (r - w), Math.sin(angle) * (r - w)])
      }
      g.beginPath(); for (const [x, y] of [...out, ...back]) g.lineTo(x, y); g.closePath(); g.fill()
    }
    const draw = (t: number): void => {
      const dt = Math.min(0.1, (t - last) / 1_000), time = t / 1_000, is = now.current.state, heard = now.current.loud()
      last = t
      const go = (from: number, to: number, up: number, down: number): number => from + (to - from) * (1 - Math.exp(-dt / (to > from ? up : down)))
      voice = go(voice, is === 'speaking' ? heard.voice : 0, 0.05, 0.22)
      person = go(person, is === 'listening' || is === 'hearing' ? heard.person : 0, 0.05, 0.28)
      red = go(red, is === 'muted' ? 0.42 : is === 'speaking' ? 1 : 0.8, 0.2, 0.3)
      // The turn is always finished, faster once nobody waits any more, so the stars come back to their place.
      const turns = is === 'thinking' || is === 'waking'
      if (turns || turnAt(part) !== 0) part = (part + dt / ROUND * (turns ? 1 : 2)) % 1
      else part = 0
      const breath = calm || is === 'muted' ? 0 : Math.sin(time * 1.5) * 5
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height)
      const k = c.width / BOX
      g.setTransform(k, 0, 0, k, MIDDLE * k, MIDDLE * k)
      if (!calm) g.rotate(turnAt(part) * Math.PI / 180)
      g.scale(1 + breath / RADIUS, 1 + breath / RADIUS)
      g.fillStyle = voice > 0.02 ? bright! : usual!
      g.globalAlpha = red
      g.fill(stars)
      const reach = calm ? 0 : far, heavier = calm ? 1 + voice * 3 : 1 + voice * 0.8
      if (!calm && size >= 80) for (const [late, seen] of [[0.09, 0.28], [0.045, 0.5]] as const) { g.globalAlpha = red * seen * Math.min(1, voice * 4); if (g.globalAlpha > 0.01) for (const side of [-1, 1]) string(side, time - late, voice, reach, thick * 0.7, 0) }
      g.globalAlpha = red
      for (const side of [-1, 1]) string(side, time, voice, reach, thick * heavier, 0)
      const near = Math.min(1, person * 3)
      if (near > 0.01) { g.fillStyle = ink!; g.globalAlpha = near; for (const side of [-1, 1]) string(side, time * 1.12 + 3, person, reach, thick * (calm ? 1 + person * 3 : 0.9), 52 * near) }
      g.globalAlpha = 1
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frame); fresh() }
  }, [size, still])
  return <span className="strings" style={{ width: size, height: size }} aria-hidden="true"><canvas ref={canvas} /><Drawn of={size < 32 ? 'mark-small' : 'mark'} /></span>
}
