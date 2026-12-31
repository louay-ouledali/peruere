import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { add, back, canBack, canForward, forward, fromJSON, INKS, paint, point, RUBBER, strokes, toJSON, WIDTHS, type Sketch as Drawing, type Stroke } from '../lib/sketch.ts'
import { Button } from './basics.tsx'
import { IconButton } from './Icons.tsx'
import './sketch.css'

/** A white sheet to draw on with a mouse, a pen or a finger. `start` is what `onSave` gave as strokes before. */
export function Sketch({ start, onSave, onClose }: { start?: string; onSave: (png: Blob, strokes: string) => void; onClose: () => void }): ReactNode {
  const [sketch, setSketch] = useState<Drawing>(() => fromJSON(start)), [ink, setInk] = useState<string>(INKS[0][1]), [width, setWidth] = useState<number>(WIDTHS[1][1]), [rubber, setRubber] = useState(false)
  const [place, setPlace] = useState({ w: 0, h: 0 }), canvas = useRef<HTMLCanvasElement>(null), root = useRef<HTMLDivElement>(null)
  const drawing = useRef<{ id: number; pen: boolean; stroke: Stroke } | null>(null)
  // A sheet that was drawn in a larger place is shown smaller, whole.
  const scale = Math.min(1, sketch.w ? place.w / sketch.w : 1, sketch.h ? place.h / sketch.h : 1) || 1
  const context = (): CanvasRenderingContext2D | null => {
    const c = canvas.current?.getContext('2d') ?? null, k = scale * devicePixelRatio
    c?.setTransform(k, 0, 0, k, 0, 0)
    return c
  }
  useEffect(() => {
    root.current?.focus()
    const seen = new ResizeObserver(([e]) => setPlace({ w: e!.contentRect.width, h: e!.contentRect.height }))
    seen.observe(canvas.current!)
    return () => seen.disconnect()
  }, [])
  useEffect(() => {
    const c = canvas.current!
    c.width = Math.max(1, Math.round(place.w * devicePixelRatio)); c.height = Math.max(1, Math.round(place.h * devicePixelRatio))
    const pen = context()
    if (pen) for (const s of strokes(sketch)) paint(pen, s)
  }, [sketch, place])

  const at = (e: { clientX: number; clientY: number; pressure: number; pointerType: string }, p: number[]): boolean => {
    const box = canvas.current!.getBoundingClientRect()
    return point(p, (e.clientX - box.left) / scale, (e.clientY - box.top) / scale, e.pointerType === 'pen' ? e.pressure : 0.5)
  }
  const down = (e: PointerEvent<HTMLCanvasElement>): void => {
    // A pen wins over the hand that rests on the sheet. Two fingers don't draw two lines.
    if ((e.pointerType === 'mouse' && e.button !== 0) || (drawing.current && !(e.pointerType === 'pen' && !drawing.current.pen))) return
    e.preventDefault(); root.current?.focus(); e.currentTarget.setPointerCapture(e.pointerId)
    // The other end of a pen rubs out.
    const stroke: Stroke = { c: rubber || (e.buttons & 32) !== 0 ? RUBBER : ink, w: width, p: [] }
    drawing.current = { id: e.pointerId, pen: e.pointerType === 'pen', stroke }
    at(e, stroke.p)
    const pen = context()
    if (pen) paint(pen, stroke)
  }
  const move = (e: PointerEvent<HTMLCanvasElement>): void => {
    const d = drawing.current
    if (!d || d.id !== e.pointerId) return
    const had = d.stroke.p.length / 3
    for (const one of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) at(one, d.stroke.p)
    const pen = context()
    if (pen && d.stroke.p.length / 3 > had) paint(pen, d.stroke, Math.max(0, had - 1))
  }
  const up = (e: PointerEvent<HTMLCanvasElement>): void => {
    const d = drawing.current
    if (!d || d.id !== e.pointerId) return
    drawing.current = null
    setSketch((s) => ({ ...add(s, d.stroke), w: Math.max(s.w, place.w / scale), h: Math.max(s.h, place.h / scale) }))
  }
  const keys = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey
    if (key === 'escape') { e.preventDefault(); e.stopPropagation(); onClose() }
    else if (ctrl && key === 'z' && !e.shiftKey) { e.preventDefault(); setSketch(back) }
    else if (ctrl && (key === 'y' || key === 'z')) { e.preventDefault(); setSketch(forward) }
  }
  const keep = (): void => {
    const out = document.createElement('canvas'), w = Math.max(1, Math.round(sketch.w || place.w)), h = Math.max(1, Math.round(sketch.h || place.h)), k = Math.min(2, 4_096 / Math.max(w, h))
    out.width = Math.round(w * k); out.height = Math.round(h * k)
    const pen = out.getContext('2d')!
    pen.fillStyle = '#ffffff'; pen.fillRect(0, 0, out.width, out.height); pen.scale(k, k)
    for (const s of strokes(sketch)) paint(pen, s)
    out.toBlob((png) => { if (png) onSave(png, toJSON({ ...sketch, w, h })) }, 'image/png')
  }
  const some = strokes(sketch).length > 0
  return (
    <div ref={root} className="sketch" tabIndex={-1} onKeyDown={keys}>
      <div className="sketch-tools">
        <span role="group" aria-label="Width">{WIDTHS.map(([name, w]) => <button key={w} type="button" className="sketch-dot" aria-label={name} title={name} aria-pressed={width === w} onClick={() => setWidth(w)}><i style={{ width: w + 3, height: w + 3, background: 'currentcolor' }} /></button>)}</span>
        <span role="group" aria-label="Colour">{INKS.map(([name, c]) => <button key={c} type="button" className="sketch-dot" aria-label={name} title={name} aria-pressed={!rubber && ink === c} onClick={() => { setInk(c); setRubber(false) }}><i style={{ background: c }} /></button>)}</span>
        <span><IconButton icon="rubber" look="small" tip="Rubber" aria-pressed={rubber} onClick={() => setRubber(!rubber)} />
          <IconButton icon="back" look="small" tip="Undo (Ctrl Z)" disabled={!canBack(sketch)} onClick={() => setSketch(back)} />
          <IconButton icon="forward" look="small" tip="Do it again (Ctrl Y)" disabled={!canForward(sketch)} onClick={() => setSketch(forward)} /></span>
        <Button small look="main" disabled={!some} onClick={keep}>Keep it</Button>
      </div>
      <canvas ref={canvas} aria-label="The sheet" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} />
    </div>
  )
}
