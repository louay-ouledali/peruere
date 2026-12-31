import { create } from 'zustand'
import type { Message, WebFound, WebItem, WebMoney, WebPicture, WebPlace, WebRecipe, WebSource, WebVideo, WebWeather } from '@app/shared'
import { client } from './client.ts'

/** What calls brought that are still running. `tool.done` brings the last word, so this is only for the time before. */
export const useFound = create<Record<string, WebFound>>(() => ({}))
client.on('web.found', ({ callId, found }) => useFound.setState({ [callId]: found }))

/** Everything one answer found, put together: two searches for recipes make one row of cards. */
export interface Shown { recipes: (WebRecipe & { source?: WebSource })[]; places: WebPlace[]; pictures: WebPicture[]; items: (WebItem & { source?: WebSource })[]; videos: WebVideo[]; weather: WebWeather[]; money: WebMoney[]; sources: WebSource[]; /** Pages worth opening, when there is nothing better to show. */ links: number[]; notes: string[]; /** Only open sources were asked. */ open: boolean }
export function shownOf(m: Pick<Message, 'steps' | 'web'>, early: Record<string, WebFound> = {}): Shown | null {
  const all = [...(m.steps ?? []).flatMap((s) => s.calls.map((c) => c.web ?? early[c.id])), m.web].filter((f): f is WebFound => !!f)
  if (!all.length) return null
  const sources = new Map(all.flatMap((f) => f.sources.map((s) => [s.n, s] as const))), cards = all.flatMap((f) => f.cards)
  const once = <T,>(list: T[], key: (x: T) => string): T[] => [...new Map(list.map((x) => [key(x), x])).values()]
  return {
    recipes: once(cards.flatMap((c) => (c.kind === 'recipes' ? c.recipes : [])), (r) => String(r.n)).map((r) => ({ ...r, ...(sources.has(r.n) ? { source: sources.get(r.n)! } : {}) })),
    places: once(cards.flatMap((c) => (c.kind === 'places' ? c.places : [])), (p) => `${p.name} ${p.lat} ${p.lon}`),
    pictures: once(cards.flatMap((c) => (c.kind === 'pictures' ? c.pictures : [])), (p) => p.id),
    items: once(cards.flatMap((c) => (c.kind === 'items' ? c.items : [])), (x) => String(x.n)).map((x) => ({ ...x, ...(sources.has(x.n) ? { source: sources.get(x.n)! } : {}) })),
    videos: once(cards.flatMap((c) => (c.kind === 'videos' ? c.videos : [])), (v) => v.id),
    weather: once(cards.flatMap((c) => (c.kind === 'weather' ? [c.weather] : [])), (x) => x.place),
    money: once(cards.flatMap((c) => (c.kind === 'money' ? [c.money] : [])), (x) => `${x.from} ${x.amount} ${x.to.map((t) => t.code).join(' ')}`),
    sources: [...sources.values()], links: [...new Set(cards.flatMap((c) => (c.kind === 'links' ? c.links : [])))],
    open: all.some((f) => f.open),
    notes: [...new Set(all.map((f) => f.note).filter((n): n is string => !!n))],
  }
}
const pages = new WeakMap<readonly Message[], Map<number, WebSource>>()
export function pagesOf(list: readonly Message[]): Map<number, WebSource> {
  const known = pages.get(list)
  if (known) return known
  const out = sourcesOf(list)
  pages.set(list, out)
  return out
}
export function keepPages(before: readonly Message[], now: readonly Message[]): void {
  const known = pages.get(before)
  if (known) pages.set(now, known)
}

/** The pages of a whole chat by number. An answer may cite what an earlier one found. */
export function sourcesOf(messages: readonly Pick<Message, 'steps' | 'web'>[]): Map<number, WebSource> {
  const out = new Map<number, WebSource>()
  for (const m of messages) for (const f of [...(m.steps ?? []).flatMap((s) => s.calls.map((c) => c.web)), m.web]) for (const s of f?.sources ?? []) out.set(s.n, s)
  return out
}
/** Which pages the text names, in the order it does. */
export const citedIn = (text: string): number[] => [...new Set([...text.matchAll(/\[(\d{1,4}(?:\s*,\s*\d{1,4})*)\](?!\()/g)].flatMap((m) => m[1]!.split(',').map(Number)))]

interface Node { type: string; value?: string; url?: string; label?: string; children?: Node[] }
/** Turns [1] and [1, 2] in the words of an answer into links the window knows. Code and real links stay as they are. */
export function citeNumbers() {
  return (tree: Node): void => {
    const cite = (n: number): Node => ({ type: 'link', url: `#cite-${n}`, children: [{ type: 'text', value: String(n) }] })
    const walk = (node: Node): void => {
      if (!node.children) return
      node.children = node.children.flatMap((c): Node[] => {
        // A model may write its own list of addresses below. The number still means the page the app has read.
        if (c.type === 'linkReference' && /^\d{1,4}$/.test(c.label ?? '')) return [cite(Number(c.label))]
        if (c.type === 'text' && c.value?.includes('[')) {
          const out: Node[] = []
          let at = 0
          for (const m of c.value.matchAll(/\s?\[(\d{1,4}(?:\s*,\s*\d{1,4})*)\]/g)) {
            if (m.index > at) out.push({ type: 'text', value: c.value.slice(at, m.index) })
            out.push(...m[1]!.split(',').map((n) => cite(Number(n))))
            at = m.index + m[0].length
          }
          return at ? [...out, ...(at < c.value.length ? [{ type: 'text', value: c.value.slice(at) }] : [])] : [c]
        }
        if (c.type !== 'link' && c.type !== 'linkReference') walk(c)
        return [c]
      })
    }
    walk(tree)
  }
}

// Pictures and maps. The service fetched them, so the window itself never calls a site.

const kept = new Map<string, Promise<string | null>>()
function keep(key: string, most: number, load: () => Promise<{ type: string; data: string } | null>): Promise<string | null> {
  const had = kept.get(key)
  if (had) return had
  const p = load().then((x) => (x ? `data:${x.type};base64,${x.data}` : null))
  // What isn't there now may be there later.
  p.then((x) => { if (!x) kept.delete(key) }, () => kept.delete(key))
  if (kept.size >= most) kept.delete(kept.keys().next().value!)
  kept.set(key, p)
  return p
}
export const webPicture = (id: string): Promise<string | null> => keep(id, 260, () => client.ask('web.picture', { id }))
export const tile = (t: { z: number; x: number; y: number }, load: boolean): Promise<string | null> => keep(`${t.z}/${t.x}/${t.y}${load ? '' : ' kept'}`, 260, () => client.ask('web.tile', { ...t, ...(load ? { load: true as const } : {}) }))

export const TILE = 256, MOST_ZOOM = 19, LEAST_ZOOM = 2
export interface View { lat: number; lon: number; zoom: number }
/** A place on the flat map of the whole world, in dots at this zoom. */
export function dots({ lat, lon, zoom }: View): { x: number; y: number } {
  const n = TILE * 2 ** zoom, r = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n }
}
export function moved(v: View, dx: number, dy: number): View {
  const n = TILE * 2 ** v.zoom, p = dots(v), y = Math.max(0, Math.min(n, p.y + dy)), x = (((p.x + dx) % n) + n) % n
  return { zoom: v.zoom, lon: (x / n) * 360 - 180, lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI }
}
/** The squares that fill a window of this size, and where each one lies in it. */
export function squaresIn(v: View, width: number, height: number): { z: number; x: number; y: number; left: number; top: number; key: string }[] {
  const n = 2 ** v.zoom, c = dots(v), left = c.x - width / 2, top = c.y - height / 2, out = []
  for (let y = Math.max(0, Math.floor(top / TILE)); y <= Math.min(n - 1, Math.floor((top + height - 1) / TILE)); y++) {
    for (let x = Math.floor(left / TILE); x <= Math.floor((left + width - 1) / TILE); x++) out.push({ z: v.zoom, x: ((x % n) + n) % n, y, left: Math.round(x * TILE - left), top: Math.round(y * TILE - top), key: `${v.zoom}/${x}/${y}` })
  }
  return out
}
/** The view that shows all of these places at once. */
export function around(places: { lat: number; lon: number; zoom: number }[], width: number, height: number): View {
  const [first] = places
  if (places.length < 2) return { lat: first!.lat, lon: first!.lon, zoom: first!.zoom }
  const lats = places.map((p) => p.lat), lons = places.map((p) => p.lon), middle = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lon: (Math.min(...lons) + Math.max(...lons)) / 2 }
  for (let zoom = 17; zoom > LEAST_ZOOM; zoom--) {
    const all = places.map((p) => dots({ ...p, zoom })), wide = Math.max(...all.map((p) => p.x)) - Math.min(...all.map((p) => p.x)), high = Math.max(...all.map((p) => p.y)) - Math.min(...all.map((p) => p.y))
    if (wide <= width - 90 && high <= height - 100) return { ...middle, zoom }
  }
  return { ...middle, zoom: LEAST_ZOOM }
}
/** "35 minutes", "1 h 20 min". */
export const minutesText = (n: number): string => (n < 90 ? `${n} minutes` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}`)
