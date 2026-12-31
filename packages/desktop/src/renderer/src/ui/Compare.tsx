import { useState, type KeyboardEvent, type PointerEvent, type ReactNode, type SyntheticEvent } from 'react'
import { byKey, frameOf, placeAt, type Size } from '../lib/compare.ts'
import './compare.css'

/** A picture before and after, on each other, with one handle to pull. */
export function Compare({ before, after, name }: { before: string; after: string; name: string }): ReactNode {
  const [at, setAt] = useState(0.5), [sizes, setSizes] = useState<Record<string, Size>>({})
  const frame = frameOf(sizes[before] ?? null, sizes[after] ?? null, window.innerHeight * 0.7)
  const measure = (e: SyntheticEvent<HTMLImageElement>): void => { const i = e.currentTarget, src = i.getAttribute('src')!, size = { w: i.naturalWidth, h: i.naturalHeight }; setSizes((all) => ({ ...all, [src]: size })) }
  const pull = (e: PointerEvent<HTMLDivElement>): void => { const box = e.currentTarget.getBoundingClientRect(); setAt(placeAt(e.clientX, box.left, box.width)) }
  const keys = (e: KeyboardEvent): void => { const next = byKey(at, e.key, e.shiftKey); if (next !== null) { e.preventDefault(); setAt(next) } }
  return (
    <div className="compare" role="slider" tabIndex={0} aria-label={`${name}: before on the left, after on the right`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at * 100)} aria-valuetext={`${Math.round(at * 100)} percent before`} style={frame ? { width: frame.width, aspectRatio: frame.ratio } : undefined} onKeyDown={keys}
      onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus(); e.preventDefault(); pull(e) }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) pull(e) }}>
      <img src={before} alt={`${name}, before`} draggable={false} onLoad={measure} style={{ clipPath: `inset(0 ${(1 - at) * 100}% 0 0)` }} />
      <img src={after} alt={`${name}, after`} draggable={false} onLoad={measure} style={{ clipPath: `inset(0 0 0 ${at * 100}%)` }} />
      <i aria-hidden="true" style={{ left: `${at * 100}%` }} />
    </div>
  )
}
