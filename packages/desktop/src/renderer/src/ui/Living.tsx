import { useEffect, useRef, useState, type ReactNode } from 'react'
import { worldOf, type Wall as WallType } from '@app/shared'
import { setEngine, sparks, tellAll, useAlive } from '../lib/alive.ts'
import { colour, onLook } from '../lib/look.ts'
import { Sparks, type SparksState } from '../lib/sparks.ts'
import { Wall } from './Wall.tsx'

/** How much of it shows, from faint to clear. */
const SHOWS = [0.6, 1, 1.4] as const
const hex = (name: string, other: string): string => { const c = colour(name); return /^#[0-9a-f]{6}$/i.test(c) ? c : other }
function stateOf(wall: WallType): SparksState {
  const light = document.documentElement.dataset.ground === 'light'
  // On a dark ground the light parts are white and the colour is the brighter one, as sparks are.
  return { world: worldOf(wall.art), inks: [hex(light ? 'accent' : 'accent-line', '#c2203c'), hex('ink', '#ffffff'), hex('accent-second', '#ff8a3c')], ground: hex('ground', '#000000'), power: SHOWS[wall.clear - 1]!, lively: !wall.calm }
}
/** A background that lives, behind the whole window. Where the computer can't draw it, or somebody wants less motion, its still drawing stands there. */
export function Living({ wall }: { wall: WallType }): ReactNode {
  const box = useRef<HTMLDivElement>(null), [still, setStill] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches), latest = useRef(wall)
  latest.current = wall
  const put = (): void => { const e = sparks(); if (!e) return; const s = stateOf(latest.current); e.set(s); useAlive.setState((was) => ({ world: s.world, figures: s.lively, tint: was.tint + 1 })) }
  useEffect(() => {
    if (still) return
    // A new canvas each time: one whose drawing was closed can't be drawn on again.
    const canvas = document.createElement('canvas'); box.current!.append(canvas)
    let e: Sparks | null = null
    try { e = new Sparks(canvas) } catch (fault) { console.warn('The living background could not start.', fault) }
    if (!e?.ok) { canvas.remove(); setStill(true); return }
    setEngine(e); put()
    const off = onLook(put), sized = new ResizeObserver(tellAll); sized.observe(document.documentElement); document.documentElement.toggleAttribute('data-living', true)
    return () => {
      off(); sized.disconnect(); e.close(); canvas.remove()
      // At the end of the setup the one of the app is there before this one goes.
      if (sparks() !== e) return
      setEngine(null); document.documentElement.removeAttribute('data-living'); useAlive.setState({ world: null, figures: false })
    }
  }, [still])
  useEffect(put, [wall.art, wall.clear, wall.calm])
  return still ? <Wall wall={wall} /> : <div className="living" ref={box} aria-hidden="true" />
}
