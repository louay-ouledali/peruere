import { useEffect, useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { claim, into, keepLoad, lastLoad, lineDots, logoDots, sparks, stage, takeFlying, useAlive } from '../lib/alive.ts'
import type { Box, Dot } from '../lib/sparks.ts'
import { signOf } from '../lib/signs.ts'
import { Icon } from './Icons.tsx'
import { Logo } from './Logo.tsx'

/** What the figure shows: the logo at rest, thinking, the model on its way into memory, or the tool that works now. */
export type Does = 'rest' | 'think' | 'load' | 'write' | 'tool'
const BUSY: Record<Does, number> = { rest: 0, think: 0.8, load: 0.5, /* So little that no logo gathers beside the words while somebody reads them. */ write: 0.08, tool: 0.9 }

/** Where it stands in the window, or nothing while it is scrolled out of the messages. */
function placeOf(e: Element | null): Box | null {
  if (!e?.isConnected) return null
  const r = e.getBoundingClientRect(), around = e.closest('.messages')?.getBoundingClientRect()
  return !r.width || (around && (r.bottom > around.bottom + 14 || r.top < around.top - 14)) ? null : { x: r.x, y: r.y, w: r.width, h: r.height }
}
const rnd = Math.random
/** The logo, small, and around it two tails of sparks that go round. */
function thinking(): Dot[] {
  const inside = logoDots().map(([x, y, ink]): Dot => [0.5 + (x - 0.5) * 0.6, 0.5 + (y - 0.5) * 0.6, ink]), count = Math.round(inside.length * 1.3)
  return [...inside, ...Array.from({ length: count }, (_, i): Dot => { const far = rnd() ** 1.8, turn = (i % 2) * Math.PI - far * 2.7, R = 0.47 + (rnd() - 0.5) * (0.02 + far * 0.07); return [0.5 + Math.cos(turn) * R, 0.5 + Math.sin(turn) * R, far < 0.12 ? 1 : i % 3 ? 0 : 2, 1] })]
}

/**
 * The logo made of sparks, for a living background. It keeps to its small place in the page. Without such a background, or while another figure is there, the drawn logo stands in its place.
 */
export function Figure({ size, does = 'rest', tool, rank = 1 }: { size: number; does?: Does; tool?: string | null; rank?: number }): ReactNode {
  const id = useId(), box = useRef<HTMLSpanElement>(null), on = useAlive((s) => s.figures), mine = useAlive((s) => s.owner === id), tint = useAlive((s) => s.tint), sign = does === 'tool' && tool ? signOf(tool) : null, before = useRef<Does | null>(null)
  useLayoutEffect(() => (on ? claim(id, rank) : undefined), [on, rank])
  useEffect(() => { stage({ busy: BUSY[does] }); return () => stage({ busy: 0 }) }, [does])
  useEffect(() => {
    const e = sparks(), here = placeOf(box.current)
    if (!on || !mine || !e || !box.current) return
    const was = before.current, big = size > 100; before.current = does
    e.place(() => placeOf(box.current))
    if (!here) return
    const count = big ? 2_600 : 760, all = { box: here, count, size: big ? 1.25 : 0.72, from: does === 'rest' ? undefined : takeFlying(), lift: big ? 1 : 1.6 }, svg = sign && box.current.querySelector('svg')
    if (does === 'load') e.go(into(logoDots(), here).map(([x, y, ink]): Dot => [x, y, ink, rnd(), Math.min(1, Math.max(0, 1 - (y - here.y) / here.h + (rnd() - 0.5) * 0.12))]), { ...all, fx: 4, long: 0.9 })
    else if (svg) e.go(into(lineDots(svg), here), { ...all, fx: 2, long: 0.7 })
    else if (does === 'think' || does === 'tool') e.go(into(thinking(), here), { ...all, fx: 1, long: was ? 0.7 : 1 })
    else e.go(into(logoDots(), here), { ...all, fx: 0, long: was ? 0.7 : 1 })
    // It is done: a wave goes through the background once more.
    if (does === 'rest' && was && was !== 'rest') e.jolt(0.7); else if (does === 'tool') e.jolt(0.35, false)
  }, [on, mine, does, sign, size, tint])
  useEffect(() => (on && mine ? () => sparks()?.place(null) : undefined), [on, mine])
  // Nobody knows how far a model is on its way into memory, so it goes by how long it took the last time, and never says it is there before it is.
  useEffect(() => {
    if (does !== 'load') return
    const began = performance.now(), usual = lastLoad(), t = setInterval(() => sparks()?.progress(0.94 * (1 - Math.exp(-1.9 * (performance.now() - began) / usual))), 120)
    sparks()?.progress(0)
    return () => { clearInterval(t); sparks()?.progress(1); keepLoad(performance.now() - began) }
  }, [does])
  if (!on || !mine) return <Logo size={size > 100 ? size : 46} loading={does !== 'rest'} />
  return <span className="figure" ref={box} style={{ '--side': `${size}px` } as CSSProperties} aria-hidden="true">{sign && <Icon name={sign} />}</span>
}

/** The frame a picture is made in. Sparks lie at its bottom and rise to fill it, as far as the picture is. */
export function Filling({ part }: { part: number }): ReactNode {
  const id = useId(), box = useRef<HTMLSpanElement>(null), on = useAlive((s) => s.figures), mine = useAlive((s) => s.owner === id), tint = useAlive((s) => s.tint)
  useLayoutEffect(() => (on ? claim(id, 2) : undefined), [on])
  useEffect(() => {
    const e = sparks(), here = placeOf(box.current)
    if (!on || !mine || !e) return
    e.place(() => placeOf(box.current))
    if (here) e.go(Array.from({ length: 2_200 }, (): Dot => { const x = rnd(), y = rnd(); return [here.x + x * here.w, here.y + y * here.h, rnd() < 0.2 ? 1 : rnd() < 0.45 ? 2 : 0, rnd(), Math.min(1, Math.max(0, 1 - y + (rnd() - 0.5) * 0.14))] }), { fx: 9, box: here, count: 2_200, size: 1, long: 1.1, lift: 1 })
    return () => e.place(null)
  }, [on, mine, tint])
  useEffect(() => { if (on && mine) sparks()?.progress(part) }, [on, mine, part])
  return <span className="filling" ref={box} aria-hidden="true" />
}
