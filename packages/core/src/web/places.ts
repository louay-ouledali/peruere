/** Places from OpenStreetMap: what a map service answers, in plain words. */
export interface Spot { osm: string; name: string; what?: string; address?: string; city?: string; lat: number; lon: number; zoom: number }
export interface Details { hours?: string[]; phone?: string; website?: string; wikipedia?: { language: string; title: string } }
type Thing = Record<string, unknown>
const obj = (v: unknown): Thing => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Thing) : {})
const str = (v: unknown, most = 200): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, most) : undefined)
const KIND: Record<string, string> = { N: 'node', W: 'way', R: 'relation' }

/** The zoom at which a stretch of this many degrees fills about 500 dots. */
function zoomFor(extent: unknown): number {
  if (!Array.isArray(extent) || extent.length !== 4 || !extent.every((n) => typeof n === 'number')) return 17
  const [w, n, e, s] = extent as [number, number, number, number], wide = Math.max(Math.abs(e - w), Math.abs(n - s) * 1.5, 1e-5)
  return Math.max(3, Math.min(17, Math.floor(Math.log2((500 / 256) * (360 / wide)))))
}
export function spots(raw: string): Spot[] {
  let all: unknown
  try { all = obj(JSON.parse(raw))['features'] } catch { return [] }
  return (Array.isArray(all) ? all : []).flatMap((f: unknown) => {
    const p = obj(obj(f)['properties']), at = obj(obj(f)['geometry'])['coordinates']
    const [lon, lat] = Array.isArray(at) ? (at as unknown[]) : [], name = str(p['name']) ?? str([p['street'], p['housenumber']].filter(Boolean).join(' '))
    const kind = KIND[String(p['osm_type'])], id = Number(p['osm_id'])
    if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !name || !kind || !Number.isSafeInteger(id)) return []
    const street = [str(p['street']), str(p['housenumber'])].filter(Boolean).join(' '), city = str(p['city']) ?? (p['type'] === 'city' ? name : undefined)
    const address = [street, [str(p['postcode']), city].filter(Boolean).join(' '), str(p['country'])].filter(Boolean).join(', ')
    const value = str(p['osm_value'], 40)
    return [{ osm: `${kind}/${id}`, name, lat, lon, zoom: zoomFor(p['extent']), ...(value && value !== 'yes' ? { what: value.replaceAll('_', ' ') } : {}), ...(address ? { address } : {}), ...(city ? { city } : {}) }]
  })
}
export function details(raw: string): Details {
  let first: unknown
  try { const j = JSON.parse(raw) as unknown; first = Array.isArray(j) ? j[0] : undefined } catch { return {} }
  const t = obj(obj(first)['extratags']), hours = str(t['opening_hours'], 500), site = str(t['website'] ?? t['contact:website'], 500), wiki = /^([a-z-]{2,12}):(.+)$/.exec(str(t['wikipedia'], 300) ?? ''), phone = str(t['phone'] ?? t['contact:phone'], 60)
  return { ...(hours ? { hours: openingHours(hours) } : {}), ...(phone ? { phone } : {}), ...(site && /^https?:\/\//.test(site) ? { website: site } : {}), ...(wiki ? { wikipedia: { language: wiki[1]!, title: wiki[2]! } } : {}) }
}
const DAYS: Record<string, string> = { Mo: 'Monday', Tu: 'Tuesday', We: 'Wednesday', Th: 'Thursday', Fr: 'Friday', Sa: 'Saturday', Su: 'Sunday', PH: 'Public holidays' }
/** "Mo-Fr 09:00-18:00; Su off" as lines a person reads. What has another form stays exactly as it was entered: a wrong guess would be worse. */
export function openingHours(text: string): string[] {
  if (text.trim() === '24/7') return ['Always open']
  return text.split(';').map((r) => r.trim()).filter(Boolean).slice(0, 14).map((rule) => {
    const m = /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?(?:,\s?)?)+)?\s*((?:\d\d:\d\d-\d\d:\d\d(?:,\s?)?)+|off|closed)$/.exec(rule)
    if (!m) return rule
    const days = m[1]?.trim().split(/,\s?/).filter(Boolean).map((d) => d.split('-').map((x) => DAYS[x]).join(' to ')).join(', ') ?? 'Every day'
    return `${days} ${/off|closed/.test(m[2]!) ? 'closed' : m[2]!.split(/,\s?/).filter(Boolean).map((t) => t.replace('-', ' to ')).join(' and ')}`
  })
}
export const links = (s: Spot): { osm: string; google: string } => ({ osm: `https://www.openstreetmap.org/${s.osm}`, google: `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: [s.name, s.address].filter(Boolean).join(', ') || `${s.lat},${s.lon}` })}` })
/** Whether somebody asked for a kind of place, such as "cafés in Lyon", and wants to choose. One place is meant when its whole name stands in the question and the rest only says where. */
export function severalIn(question: string, found: Spot[]): boolean {
  const words = (s: string): string[] => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [], [first] = found
  if (!first || found.length < 2) return false
  const asked = words(question), name = words(first.name), where = new Set([...name, ...words(first.address ?? ''), ...words(first.city ?? ''), ...'the of in at near by to a an where is map show me le la les de du des d l à a au aux en près pres der die das in am bei von el los las del'.split(' ')])
  if (!name.length || !name.every((w) => asked.includes(w)) || asked.some((w) => !where.has(w))) return true
  return found.filter((s) => s.name === first.name && s.what === first.what).length > 2
}
/** The squares around a point, 3 by 3: what a small map shows at first. */
export function squares({ lat, lon, zoom: z }: { lat: number; lon: number; zoom: number }): { z: number; x: number; y: number }[] {
  const n = 2 ** z, r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180
  const x = Math.floor(((lon + 180) / 360) * n), y = Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n)
  return [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ z, x: (((x + dx) % n) + n) % n, y: y + dy }))).filter((t) => t.y >= 0 && t.y < n)
}
