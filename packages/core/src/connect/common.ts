import { SaidNo } from './line.ts'

/** What the lines to mail and calendars need alike: careful reading of answers, addresses of people, and times as models write them. */
export type Obj = Record<string, unknown>
export const object = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {}), list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(object) : [])
export const word = (v: unknown, most = 300): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, most) : undefined)
export const some = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as Partial<T>
/** The most of a mail or a file that is brought. */
export const MANY = 60_000

const ADDRESS = /^[^\s<>()[\]\\,;:"@]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i
export function peopleIn(to: string): string[] {
  const all = to.split(/[,;]+/).map((x) => (/<([^<>]+)>\s*$/.exec(x)?.[1] ?? x).trim()).filter(Boolean), wrong = all.find((x) => !ADDRESS.test(x))
  if (wrong !== undefined || !all.length) throw new SaidNo(`“${(wrong ?? to).slice(0, 80)}” is no mail address. Ask the user for it.`)
  if (all.length > 20) throw new SaidNo('That are more than 20 people. Ask the user to send it.')
  return all
}
const SIGNS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' }
export const spelled = (t: string): string => t.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,6}));/gi, (all, d: string, h: string, n: string) => { const c = d ? Number(d) : h ? parseInt(h, 16) : 0; return c ? (c < 0x110000 ? String.fromCodePoint(c) : '') : SIGNS[n?.toLowerCase()] ?? all })

// Time
export const HOUR = 3_600_000
const two = (n: number): string => String(n).padStart(2, '0')
export const dayOf = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, timeOf = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}`
export const next = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
/** “2026-12-31 14:00” or only a day, in the time of this computer. */
export function when(said: string): { at: Date; day: boolean } {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ,]+(\d{1,2})(?::(\d{2}))?(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(said.trim()), no = (): never => { throw new SaidNo(`“${said.slice(0, 60)}” is no time I can read. Write it like 2026-12-31 14:00.`) }
  if (!m) return no()
  const [y, mo, d, h, min] = m.slice(1, 6).map((x) => Number(x ?? 0)) as [number, number, number, number, number], half = m[6]?.toLowerCase(), hour = half ? (h % 12) + (half === 'pm' ? 12 : 0) : h
  if (mo < 1 || mo > 12 || d < 1 || hour > 24 || min > 59 || new Date(y, mo - 1, d).getDate() !== d) return no()
  return m[4] === undefined ? { at: new Date(y, mo - 1, d), day: true } : { at: m[7] ? new Date(`${m[1]}-${two(mo)}-${two(d)}T${two(hour)}:${two(min)}:00${m[7].toUpperCase().replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`) : new Date(y, mo - 1, d, hour, min), day: false }
}
/** Between two times the user named, or the days that come. */
export function between(i: Readonly<Record<string, string>>, days: number, now: number): { from: Date; to: Date } {
  const from = i['start'] ? when(i['start']).at : new Date(now), end = i['end'] ? when(i['end']) : null, to = end ? (end.day ? next(end.at) : end.at) : i['start'] && when(i['start']).day ? next(from) : new Date(from.getTime() + days * 24 * HOUR)
  if (to <= from) throw new SaidNo('The end is before the start.')
  return { from, to }
}
/** A time that looks free only because not all appointments came would be a promise nobody can keep. */
export const TOO_MANY = 'There are too many appointments in this time to be sure what is free. Ask for fewer days.'
/** How far free time is looked for at most. */
export const freeEnd = (from: Date, to: Date): Date => new Date(Math.min(to.getTime(), from.getTime() + 14 * 24 * HOUR))
/** The words for the model. `taken`: what takes time, sorted by its start. */
export function freeTime(taken: { from: Date; to: Date }[], from: Date, end: Date): string {
  const long = end.getTime() - from.getTime() > 24 * HOUR, free: string[] = []
  for (let day = new Date(from.getFullYear(), from.getMonth(), from.getDate()); day < end && free.length < 40; day = next(day)) {
    const night = new Date(day.getFullYear(), day.getMonth(), day.getDate(), long ? 20 : 24), stop = Math.min(end.getTime(), night.getTime()); let open = Math.max(from.getTime(), new Date(day.getFullYear(), day.getMonth(), day.getDate(), long ? 8 : 0).getTime())
    const add = (until: number): void => { if (until - open >= HOUR / 4) { const b = new Date(until), a = new Date(open); free.push(`${a.toLocaleDateString('en-US', { weekday: 'long' })} ${dayOf(a)}, ${timeOf(a)} to ${until === next(day).getTime() ? '24:00' : timeOf(b)}`) } }
    for (const t of taken) { if (t.from.getTime() >= stop) break; if (t.to.getTime() <= open) continue; add(Math.min(t.from.getTime(), stop)); open = Math.max(open, t.to.getTime()) }
    if (open < stop) add(stop)
  }
  return `${free.length ? `Free:\n${free.join('\n')}` : 'There is no free time.'}${long ? '\nOnly the time from 8:00 to 20:00 was looked at.' : ''}`
}
/** When an appointment is, for the model. */
export function timeWords(s: { from: Date; to: Date; day: boolean }): string {
  const last = s.day ? new Date(s.to.getTime() - HOUR) : s.to
  return s.day ? (dayOf(last) !== dayOf(s.from) ? `${dayOf(s.from)} to ${dayOf(last)}` : `${dayOf(s.from)}, all day`) : `${s.from.toLocaleDateString('en-US', { weekday: 'long' })} ${dayOf(s.from)} ${timeOf(s.from)} to ${dayOf(s.to) === dayOf(s.from) ? '' : `${dayOf(s.to)} `}${timeOf(s.to)}`
}
