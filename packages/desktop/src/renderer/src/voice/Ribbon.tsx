import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { H, stroke, W } from './stroke.ts'

/** The two strokes of the logo, moved by the voice. While nobody speaks they breathe a little, so one sees that it listens. */
export function Ribbon({ loud }: { loud: RefObject<number> }): ReactNode {
  const box = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, paths = box.current!.querySelectorAll('path'), from = performance.now()
    let shown = 0, t = 0, last = from, frame = 0
    const draw = (now: number): void => {
      const by = Math.min(60, now - last) / 1_000, want = Math.min(1, loud.current)
      last = now; shown += (want - shown) * Math.min(1, by * (want > shown ? 16 : 5)); if (!still) t += by * (1 + shown * 1.6)
      paths[0]!.setAttribute('d', stroke(t, shown, 1)); paths[1]!.setAttribute('d', stroke(t, shown, 0))
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [loud])
  return <svg ref={box} className="ribbon" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true"><path className="second" /><path /></svg>
}
