import { memo, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { MAP_CREDIT, type WebPlace } from '@app/shared'
import { around, dots, LEAST_ZOOM, MOST_ZOOM, moved, squaresIn, tile, TILE, type View } from '../lib/web.ts'

const Square = memo(function Square({ z, x, y, left, top, load, onMissing }: { z: number; x: number; y: number; left: number; top: number; load: boolean; onMissing: () => void }): ReactNode {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => { let on = true; tile({ z, x, y }, load).then((s) => { if (!on) return; setSrc(s); if (!s && !load) onMissing() }, () => {}); return () => { on = false } }, [z, x, y, load, onMissing])
  return src ? <img src={src} alt="" draggable={false} style={{ left, top, width: TILE, height: TILE }} /> : null
})

/**
 * A map of its own, drawn from the squares the service keeps. The window calls no map service. An old chat shows only what is still on this
 * computer, until somebody asks for more: otherwise opening it would tell the map service.
 */
export function WorldMap({ places, active, onPick, fresh, still, onOpen }: { places: WebPlace[]; active: number; onPick?: (i: number) => void; /** Somebody asked for it just now. */ fresh: boolean; /** Only to look at. A press opens the large one. */ still?: boolean; onOpen?: () => void }): ReactNode {
  const box = useRef<HTMLDivElement>(null), [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const [view, setView] = useState<View | null>(null), [load, setLoad] = useState(fresh), [missing, setMissing] = useState(false)
  const hands = useRef(new Map<number, { x: number; y: number }>()), from = useRef<{ view: View; x: number; y: number; apart: number } | null>(null)
  useLayoutEffect(() => {
    const look = (): void => { const b = box.current; if (b?.clientWidth) setSize((s) => (s?.width === b.clientWidth && s.height === b.clientHeight ? s : { width: b.clientWidth, height: b.clientHeight })) }
    look()
    const sizes = new ResizeObserver(look)
    sizes.observe(box.current!)
    return () => sizes.disconnect()
  }, [])
  const all = places.map((p) => `${p.lat} ${p.lon}`).join()
  useEffect(() => { if (size) setView(around(places, size.width, size.height)) }, [all, !size])
  // Chosen in the list beside it: the map goes there.
  const was = useRef(active)
  useEffect(() => { if (was.current !== active && places[active]) { was.current = active; setLoad(true); setView((v) => v && { lat: places[active]!.lat, lon: places[active]!.lon, zoom: Math.max(v.zoom, Math.min(16, places[active]!.zoom)) }) } }, [active, places])
  const gone = useRef(() => setMissing(true)).current
  const go = (next: (v: View) => View): void => { setLoad(true); setView((v) => v && next(v)) }
  const zoom = (by: number, at = { x: 0, y: 0 }): void => go((v) => {
    const to = Math.max(LEAST_ZOOM, Math.min(MOST_ZOOM, v.zoom + by))
    // What lies under the finger stays there.
    return to === v.zoom ? v : moved({ ...moved(v, at.x, at.y), zoom: to }, -at.x, -at.y)
  })
  const spot = (e: { clientX: number; clientY: number }): { x: number; y: number } => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 } }
  const start = (): void => { const [a, b] = [...hands.current.values()]; from.current = a && view ? { view, x: a.x, y: a.y, apart: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 } : null }
  const down = (e: PointerEvent<HTMLDivElement>): void => { if (still || (e.target as HTMLElement).closest('button, a')) return; e.currentTarget.setPointerCapture(e.pointerId); hands.current.set(e.pointerId, spot(e)); start() }
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    if (!hands.current.has(e.pointerId) || !from.current) return
    hands.current.set(e.pointerId, spot(e))
    const [a, b] = [...hands.current.values()], f = from.current
    if (a && b) {
      const now = Math.hypot(a.x - b.x, a.y - b.y), by = now > f.apart * 1.7 ? 1 : now < f.apart / 1.7 ? -1 : 0
      if (by) { zoom(by, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); from.current = { ...f, apart: now } }
    } else if (a && !f.apart) { setLoad(true); setView(moved(f.view, f.x - a.x, f.y - a.y)) }
  }
  const up = (e: PointerEvent<HTMLDivElement>): void => { hands.current.delete(e.pointerId); start() }
  const c = view && dots(view)
  return (
    <div className={`world ${still ? 'still' : ''}`} ref={box} role="group" aria-label={`Map of ${places.length === 1 ? places[0]!.name : `${places.length} places`}`} tabIndex={still ? undefined : 0}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={(e) => { if (!still) zoom(1, spot(e)) }}
      onKeyDown={(e) => { const by = ({ ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] } as Record<string, [number, number]>)[e.key]; if (e.target !== e.currentTarget) return; if (by) { e.preventDefault(); go((v) => moved(v, ...by)) } else if (e.key === '+' || e.key === '-') { e.preventDefault(); zoom(e.key === '+' ? 1 : -1) } }}>
      <div className="map-ground">{view && size && squaresIn(view, size.width, size.height).map(({ key, ...t }) => <Square key={key} {...t} load={load} onMissing={gone} />)}</div>
      {view && c && size && places.map((p, i) => {
        const d = dots({ ...p, zoom: view.zoom }), at = { left: d.x - c.x + size.width / 2, top: d.y - c.y + size.height / 2 }, pin = <svg viewBox="0 0 30 38" aria-hidden="true"><path d="M15 1.5C7.5 1.5 1.5 7.4 1.5 14.7c0 8.9 10.2 18.6 12.7 21.3a1.1 1.1 0 0 0 1.6 0c2.5-2.7 12.7-12.4 12.7-21.3C28.5 7.4 22.5 1.5 15 1.5z" />{places.length > 1 ? <text x="15" y="19.5" textAnchor="middle">{i + 1}</text> : <circle cx="15" cy="14.7" r="4.6" />}</svg>
        return onPick && places.length > 1 ? <button key={i} type="button" className={`pin ${i === active ? 'on' : ''}`} style={at} aria-label={p.name} onClick={() => onPick(i)}>{pin}</button> : <span key={i} className={`pin ${i === active ? 'on' : ''}`} style={at}>{pin}</span>
      })}
      {missing && !load && <button type="button" className="button small map-load" onClick={() => setLoad(true)}>Load the map</button>}
      {still ? <button type="button" className="map-open" aria-label="Open the map" onClick={onOpen} /> : <div className="map-zoom"><button type="button" aria-label="Closer" onClick={() => zoom(1)}>+</button><button type="button" aria-label="Further away" onClick={() => zoom(-1)}>−</button></div>}
      <a className="map-credit" href={MAP_CREDIT.address} target="_blank" rel="noreferrer">{MAP_CREDIT.text}</a>
    </div>
  )
}
