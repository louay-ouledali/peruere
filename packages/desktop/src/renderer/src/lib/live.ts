import { useEffect, useState, useSyncExternalStore } from 'react'
import { LIVE_VALUES, SIDE_LIMITS, type Live, type LiveApi, type LivePush, type LiveValue, type Reading } from '@app/shared'
import { create } from 'zustand'
import { client } from './client.ts'
import { bytes } from './format.ts'
import { EVERYWHERE, useShelf } from './shelf.ts'
import { hasSide, useSide } from './side.ts'
import { useApp } from './store.ts'

export interface HistoryPoint { at: number; reading: Reading }
type Readings = LivePush['live']['readings']
const TEN_MINUTES = 600_000, TEN_SECONDS = 10_000
const EMPTY: readonly HistoryPoint[] = []
export const useLive = create<{ at: string | null; readings: Readings; history: Partial<Record<LiveValue, readonly HistoryPoint[]>> }>(() => ({ at: null, readings: {}, history: {} }))
export const useReading = (value: LiveValue): Reading | undefined => useLive((s) => s.readings[value])
export const useHistory = (value: LiveValue): readonly HistoryPoint[] => useLive((s) => s.history[value] ?? EMPTY)

let expiry: ReturnType<typeof setTimeout> | undefined
function trimHistory(): void {
  clearTimeout(expiry)
  const now = Date.now(), history = { ...useLive.getState().history }
  let next = Infinity, changed = false
  for (const key of LIVE_VALUES) {
    const points = history[key]
    if (!points?.length) continue
    const kept = points.filter((p) => p.at + TEN_MINUTES > now)
    if (kept.length !== points.length) { history[key] = kept; changed = true }
    if (kept[0]) next = Math.min(next, kept[0].at + TEN_MINUTES)
  }
  if (changed) useLive.setState({ history })
  if (Number.isFinite(next)) expiry = setTimeout(trimHistory, next - now)
}

export function hearLive({ at, readings }: LivePush['live']): void {
  const now = Date.now()
  useLive.setState((s) => {
    const history = { ...s.history }
    for (const key of LIVE_VALUES) {
      const reading = readings[key], points = history[key] ?? EMPTY, last = points.at(-1)
      if (reading && (!last || now - last.at >= TEN_SECONDS)) history[key] = [...points.slice(-59), { at: now, reading }]
    }
    return { at, readings: { ...s.readings, ...readings }, history }
  })
  trimHistory()
}

const names: Record<LiveValue, string> = {
  card_heat: 'Graphics card', card_use: 'Card load', processor_use: 'Processor load', processor_heat: 'Processor temperature',
  ram: 'RAM', model_ram: 'Model RAM', disk: 'Disk', battery: 'Battery',
}
export const liveName = (live: Live): string => live.kind === 'countdown' ? 'Countdown' : names[live.show[0]!] ?? 'Live values'
/** Of a disk everybody wants to know what is left, of everything else how much is used. */
const left = (key: LiveValue, { value, of }: Reading): number => (key === 'disk' && of !== undefined ? of - value! : value!)
export function readingText(key: LiveValue, reading: Reading | undefined): string {
  if (!reading) return 'Waiting for a reading'
  if (reading.value === null) return reading.why ?? "It can't be read now."
  if (reading.unit === 'bytes') return `${bytes(left(key, reading))}${reading.of === undefined ? '' : `${key === 'disk' ? ' left' : ''} of ${bytes(reading.of)}`}`
  return `${Math.round(reading.value)}${reading.unit === 'celsius' ? ' \u00b0C' : '%'}`
}
export const secondsLeft = (live: Live): number => live.kind === 'countdown' ? Math.max(0, Math.ceil((Date.parse(live.until) - Date.now()) / 1_000) || 0) : 0
export const liveWords = (live: Live, name = liveName(live)): string => live.kind === 'countdown'
  ? `${name}: ${secondsLeft(live)} seconds left`
  : `${name}: ${live.show.map((key, i) => `${i ? `${names[key]}: ` : ''}${readingText(key, useLive.getState().readings[key])}`).join(', ')}`

/** The large figure of a part, its unit, and what it is a part of. null: nothing can be read. */
export function figureOf(key: LiveValue, reading: Reading | undefined): { number: string; unit: string; of?: string } | null {
  if (!reading || reading.value === null) return null
  if (reading.unit !== 'bytes') return { number: String(Math.round(reading.value)), unit: reading.unit === 'celsius' ? '\u00b0C' : '%' }
  const [number = '', unit = ''] = bytes(left(key, reading)).split(' ')
  return { number, unit, ...(reading.of === undefined ? {} : { of: `${key === 'disk' ? 'Free' : 'In use'}, of ${bytes(reading.of)}` }) }
}
/** Degrees, or percent. Of a disk again what is left. */
const heightOf = (key: LiveValue, r: Reading): number | null => (r.value === null ? null : r.unit !== 'bytes' ? r.value : r.of ? 100 * left(key, r) / r.of : null)
export const CURVE = { wide: 244, high: 46 }
/** Nobody looked for a while, so nothing is known about the time between. The line stops there and begins again. */
const HOLE = 45_000
/** The last ten minutes as the path of a line. Its right end is now, and a value that only trembles stays nearly flat. '' while there are fewer than two points. */
export function curveOf(key: LiveValue, points: readonly HistoryPoint[]): string {
  const end = points.at(-1)?.at ?? 0, all = points.flatMap(({ at, reading }) => { const y = heightOf(key, reading); return y === null || at <= end - TEN_MINUTES ? [] : [{ at, y }] })
  if (all.length < 2) return ''
  const low = Math.min(...all.map((p) => p.y)) - 3, high = Math.max(low + 22, Math.max(...all.map((p) => p.y)) + 1)
  return all.map(({ at, y }, i) => `${i && at - all[i - 1]!.at <= HOLE ? 'L' : 'M'}${(CURVE.wide - (end - at) / TEN_MINUTES * CURVE.wide).toFixed(1)} ${(CURVE.high - (y - low) / (high - low) * CURVE.high).toFixed(1)}`).join('')
}

/** The limit counts for the first value, by the same rule as in the core: of the battery and the disk it is what is left. */
function past(key: LiveValue, at: number, r: Reading | undefined): boolean {
  if (!r || r.value === null) return false
  if (key === 'disk') return r.of !== undefined && left(key, r) / 2 ** 30 <= at
  const value = heightOf(key, r)
  return value !== null && (key === 'battery' ? value <= at : value >= at)
}
/** What stands below the figure about its limit. `now`: it is passed, and for how long as far as anybody watched. */
export function limitOf(live: Extract<Live, { kind: 'values' }>, reading: Reading | undefined, points: readonly HistoryPoint[], time = Date.now()): { now: boolean; says: string } | null {
  const key = live.show[0], at = live.warnAt
  if (!key || at === undefined) return null
  const heat = key.endsWith('_heat'), below = key === 'battery' || key === 'disk', limit = `${at}${key === 'disk' ? ' GB' : heat ? ' \u00b0C' : '%'}`
  if (!past(key, at, reading)) return { now: false, says: `Warns ${below ? 'below' : 'above'} ${limit}` }
  let since = time
  for (let i = points.length - 1; i >= 0 && past(key, at, points[i]!.reading) && since - points[i]!.at <= HOLE; i--) since = points[i]!.at
  const minutes = Math.floor((time - since) / 60_000)
  return { now: true, says: `${below ? 'Below' : 'Above'} ${limit}${minutes ? ` for ${minutes === 1 ? '1 minute' : `${minutes} minutes`}` : ''}` }
}

/** So long before its end a timer begins to count. Until then the time it rings says more. */
const COUNTS = 30 * 60
export function nextCount(ms: number): number {
  const step = ms > COUNTS * 1_000 ? 60_000 : 1_000
  return Math.min(ms, ms % step || step)
}
/** What a timer shows: the ring with the time left, or the time it rings. */
export function timerOf(live: Extract<Live, { kind: 'countdown' }>, left: number): { big: string; says: string; /** Of the ring, 0 to 1. null: no ring. */ part: number | null; now: boolean } {
  const until = new Date(live.until), clock = until.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (!left) return { big: 'Time is up', says: `It rang at ${clock}`, part: 0, now: true }
  if (left > COUNTS) {
    const all = Math.ceil(left / 60), hours = Math.floor(all / 60), minutes = all % 60
    const span = !minutes ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : hours ? `${hours} ${hours === 1 ? 'hour' : 'hours'} ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
    const today = new Date(), tomorrow = new Date(today), day = until.toDateString()
    tomorrow.setDate(tomorrow.getDate() + 1)
    return { big: clock, says: day === today.toDateString() ? `Rings in ${span}` : day === tomorrow.toDateString() ? `Rings tomorrow, in ${span}` : `Rings ${until.toLocaleDateString()}, in ${span}`, part: null, now: false }
  }
  const whole = (Date.parse(live.until) - Date.parse(live.from)) / 1_000
  return { big: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, says: `Rings at ${clock}`, part: whole > 0 ? Math.min(1, left / whole) : 1, now: false }
}

const visible = (): boolean => document.visibilityState === 'visible'

const bodies = new Map<string, { live: Live; middle: boolean }>()
const listeners = new Set<() => void>()
let changed = (): void => {}
function subscribeSeen(fn: () => void): () => void {
  if (!hasSide()) return () => {}
  listeners.add(fn)
  document.addEventListener('visibilitychange', fn)
  return () => { listeners.delete(fn); document.removeEventListener('visibilitychange', fn) }
}

/** The part body mounts only while it is open. */
export function useLeft(live: Live): number {
  const shown = useSyncExternalStore(subscribeSeen, () => hasSide() && visible() && [...bodies.values()].some((body) => body.live === live))
  const [, tick] = useState(0), left = secondsLeft(live)
  useEffect(() => {
    if (!shown || live.kind !== 'countdown' || !left) return
    const timer = setTimeout(() => tick((n) => n + 1), nextCount(Math.max(0, Date.parse(live.until) - Date.now())))
    return () => clearTimeout(timer)
  })
  return left
}

export function showLiveBody(id: string, live: Live, el: HTMLElement): () => void {
  if (!hasSide()) return () => {}
  const chat = el.closest<HTMLElement>('.beside-chat')
  const tell = (): void => { changed(); for (const fn of listeners) fn() }
  const look = (): void => {
    if (chat?.hidden) bodies.delete(id)
    else bodies.set(id, { live, middle: !!chat })
    tell()
  }
  const observer = chat ? new MutationObserver(look) : null
  if (chat) observer?.observe(chat, { attributes: true, attributeFilter: ['hidden'] })
  look()
  return () => { observer?.disconnect(); bodies.delete(id); tell() }
}

export function followLive(): void {
  if (!hasSide()) return
  let sent: string | undefined, queued = false
  const send = (): void => {
    queued = false
    const { connected, screen } = useApp.getState()
    if (!connected) { sent = undefined; return }
    const parts: LiveApi['live.want']['in']['parts'] = []
    const shown = screen === 'chat' && visible(), side = useSide.getState()
    for (const t of useShelf.getState()[EVERYWHERE] ?? []) {
      if (t.is.kind !== 'live' || t.is.live.kind !== 'values') continue
      const { show, warnAt } = t.is.live
      const body = bodies.get(t.id)
      if (warnAt === undefined && !(shown && body && (body.middle || (side.open && side.kind === null)))) continue
      parts.push({ id: t.id, name: (t.name ?? liveName(t.is.live)).slice(0, SIDE_LIMITS.name), show, ...(warnAt === undefined ? {} : { warnAt }) })
    }
    const now = JSON.stringify(parts)
    if (now === sent) return
    sent = now
    void client.ask('live.want', { parts }).catch(() => { if (sent === now) sent = undefined })
  }
  changed = () => { if (!queued) { queued = true; queueMicrotask(send) } }
  client.on('live', hearLive)
  useShelf.subscribe(changed)
  useSide.subscribe((now, before) => { if (now.open !== before.open || now.kind !== before.kind) changed() })
  useApp.subscribe((now, before) => {
    if (!now.connected) sent = undefined
    if (now.connected !== before.connected || now.screen !== before.screen) changed()
  })
  document.addEventListener('visibilitychange', changed)
  changed()
}
