import { create } from 'zustand'
import type { World } from '@app/shared'
import mark from '../assets/mark.svg?raw'
import type { At, Box, Dot, Sparks } from './sparks.ts'

/**
 * The living background that is on now, and what the parts of the app tell it. Without one, everything here does nothing, and the app looks as it always did.
 * `figures`: sparks fly in the chat too. `tint` counts the changes of colour, so a figure puts on the new one.
 */
export const useAlive = create<{ world: World | null; figures: boolean; tint: number; owner: string | null }>(() => ({ world: null, figures: false, tint: 0, owner: null }))
let engine: Sparks | null = null
export const sparks = (): Sparks | null => engine

/** Where somebody is, how hard the model works, where the start page has its logo, and the part of the window with the words of a chat. */
const now: { at: At; busy: number; heart: Element | null; room: Element | null } = { at: 'start', busy: 0, heart: null, room: null }
export function tellAll(): void {
  const room = now.at === 'chat' && now.room?.isConnected ? now.room.getBoundingClientRect() : null; const wide = room ? Math.min(780, room.width) : 0; engine?.lane(room && { x: room.x + (room.width - wide) / 2, y: room.y, w: wide, h: room.height })
  const r = now.heart?.isConnected ? now.heart.getBoundingClientRect() : null; engine?.mood(now.busy, now.at, r && { x: r.x + r.width / 2, y: r.y + r.height / 2 })
}
export function stage(change: Partial<typeof now>): void { Object.assign(now, change); tellAll() }
export function setEngine(e: Sparks | null): void { engine = e; if (e) { e.logo(logoDots()); tellAll() } }

/** Only one figure can be there at a time. The one with the highest rank has it, and of two alike the one that came last. */
const claims = new Map<string, number>()
const settle = (): void => { let owner: string | null = null, best = -1; for (const [id, rank] of claims) if (rank >= best) { best = rank; owner = id } if (owner !== useAlive.getState().owner) useAlive.setState({ owner }) }
export function claim(id: string, rank: number): () => void { claims.set(id, rank); settle(); return () => { claims.delete(id); settle() } }

let logo: Dot[] | null = null
/** The logo as dots in a square from 0 to 1: the flame, the letter, and what is inside. */
export function logoDots(): Dot[] {
  if (logo) return logo
  const side = 340, k = side / 1_700, pen = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true })!, dots: Dot[] = []
  for (const p of new DOMParser().parseFromString(mark, 'image/svg+xml').querySelectorAll('path')) {
    const fill = p.getAttribute('fill') ?? ''
    pen.setTransform(k, 0, 0, k, 343 * k, 17 * k); pen.fillStyle = fill.includes('#pl') ? '#0f0' : fill.includes('#ps') ? '#00f' : '#f00'; pen.fill(new Path2D(p.getAttribute('d')!))
  }
  const d = pen.getImageData(0, 0, side, side).data
  for (let y = 0; y < side; y += 2) for (let x = 0; x < side; x += 2) { const i = (y * side + x) * 4; if (d[i + 3]! > 110) dots.push([(x + Math.random() * 2) / side, (y + Math.random() * 2) / side, d[i]! > d[i + 1]! && d[i]! > d[i + 2]! ? 0 : d[i + 1]! >= d[i + 2]! ? 1 : 2]) }
  return (logo = dots)
}
export const into = (dots: Dot[], b: Box): Dot[] => dots.map(([x, y, ...rest]) => [b.x + x * b.w, b.y + y * b.h, ...rest])
/** Dots along the lines of a drawn icon that stands in the page, in a square from 0 to 1. */
export function lineDots(svg: SVGSVGElement, count = 420): Dot[] {
  const all = [...svg.querySelectorAll<SVGGeometryElement>('path, rect, circle, ellipse, line, polyline')].map((e) => [e, e.getTotalLength()] as const), long = all.reduce((sum, [, l]) => sum + l, 0) || 1
  return all.flatMap(([e, l]) => Array.from({ length: Math.ceil(count * l / long) }, (): Dot => { const p = e.getPointAtLength(Math.random() * l); return [(p.x + (Math.random() - 0.5) * 1.1) / 24, (p.y + (Math.random() - 0.5) * 1.1) / 24, Math.random() < 0.3 ? 0 : 1] }))
}

let flying: { dots: Dot[]; at: number } | null = null
/** The words that were just sent become sparks. They wait here for a moment, until the answer has its place on the page and they can fly to it. */
export function sendOff(field: HTMLTextAreaElement | null, text: string): void {
  if (!engine) return
  engine.jolt(1)
  if (!field || !text || !useAlive.getState().figures) return
  const b = field.getBoundingClientRect(), style = getComputedStyle(field), left = parseFloat(style.paddingLeft) || 0, line = parseFloat(style.lineHeight) || 24, w = Math.ceil(b.width), h = Math.ceil(Math.min(b.height, 320))
  if (w < 2 || h < 2) return
  const pen = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!, dots: Dot[] = []
  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`; pen.fillStyle = '#fff'; pen.textBaseline = 'middle'
  let y = (parseFloat(style.paddingTop) || 0) + line / 2, row = ''
  const put = (): void => { pen.fillText(row, left, y); y += line; row = '' }
  for (const piece of text.slice(0, 900).split('\n')) { for (const word of piece.split(/(?<=\s)/)) { if (row && left + pen.measureText(row + word).width > w - left) put(); row += word } put(); if (y > h) break }
  const d = pen.getImageData(0, 0, w, h).data
  for (let at = 0; at < w * h; at += 2) if (d[at * 4 + 3]! > 120) dots.push([b.x + at % w, b.y + Math.floor(at / w), 1])
  for (let i = dots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [dots[i], dots[j]] = [dots[j]!, dots[i]!] }
  if (dots.length) flying = { dots, at: performance.now() }
}
export function takeFlying(): Dot[] | undefined { const f = flying; flying = null; return f && performance.now() - f.at < 4_000 ? f.dots : undefined }

/** How long a model took to load the last time, so the figure fills about as fast as it really goes. */
const TOOK = 'loading-took'
export const lastLoad = (): number => Math.min(180_000, Math.max(3_000, Number(localStorage.getItem(TOOK)) || 14_000))
export const keepLoad = (ms: number): void => { if (ms > 400) try { localStorage.setItem(TOOK, String(Math.round(ms))) } catch { /* Then it goes by the usual time. */ } }
