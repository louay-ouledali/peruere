import type { Fit, Hardware, ShopCard, ShopNumbers } from '@app/shared'
import { rooms, usableCard } from '../tuning/place.ts'

/** A message with what stands around it, for the wait until the first word. */
const MESSAGE = 500
/** What the usual size (Q4_K_M) needs for each number, with the room for a talk beside it. */
const BYTES_EACH = 0.61, TALK = 1.5e9
const line = (bytes: number, perSecond: number | null): number | null => (perSecond && perSecond > 0 ? Math.max(1, Math.round(bytes / perSecond)) : null)

/** The numbers of a size that was looked at. Without a `fit` nothing is promised but the size. */
export function numbersOf(bytes: number, fit: Fit | null, perSecond: number | null): ShopNumbers {
  const base = { bytes, downloadS: line(bytes, perSecond) }
  if (!fit) return { ...base, runs: 'unknown', write: null, firstWordS: null, card: null, ram: null, from: 'estimated' }
  const m = fit.memory, none = fit.placement === 'none'
  return {
    ...base, runs: fit.placement, write: none ? null : fit.speed.write, firstWordS: none || !(fit.speed.read > 0) ? null : Math.round((MESSAGE / fit.speed.read) * 10) / 10,
    card: none ? null : m.modelOnCard + m.contextOnCard + m.workOnCard, ram: none ? null : m.modelInRam + m.contextInRam, from: fit.speed.from,
  }
}
/** Before the head of a file was read only its rough size is known, so there is no word about the speed. */
export function roughly(c: Pick<ShopCard, 'paramsB' | 'starts'>, hw: Hardware, perSecond: number | null): ShopNumbers | null {
  if (!c.paramsB) return null
  const bytes = Math.round(c.paramsB * 1e9 * BYTES_EACH), card = usableCard(hw), room = rooms(hw, card), need = bytes + TALK
  return { bytes, downloadS: line(bytes, perSecond), runs: c.starts !== true ? 'unknown' : card && need <= room.card ? 'card' : need <= room.card + room.ram ? (card ? 'split' : 'processor') : 'none', write: null, firstWordS: null, card: null, ram: null, from: 'rough' }
}
/** Far too large for this computer. One that is only a little too large by this rough count may still run, so it is looked at. */
export function hopeless(c: Pick<ShopCard, 'paramsB' | 'starts'>, hw: Hardware): boolean {
  const n = roughly(c, hw, null), room = rooms(hw, usableCard(hw))
  return n?.runs === 'none' && n.bytes > 1.5 * (room.card + room.ram)
}
/** Runs well: on the card alone, or at a pace somebody can read along with. */
export const runsWell = (n: ShopNumbers | null): boolean => !!n && (n.write !== null ? n.write >= 10 : n.runs === 'card')

/** How fast the line is, from what downloads really reached. New ones count more, and a short stop says nothing. */
export const lineNow = (before: number | null, perSecond: number): number | null => (perSecond < 50_000 ? before : before === null ? perSecond : Math.round(before * 0.8 + perSecond * 0.2))
