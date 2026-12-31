import type { DayEvent } from '@app/shared'

/** Reads calendars in the form all of them can give out (iCalendar, RFC 5545). What is broken or not known is left out. */
interface Wall { y: number; m: number; d: number; h: number; i: number; s: number }
interface Time { wall: Wall; zone: string | null; allDay: boolean }
interface Line { name: string; params: Map<string, string>; value: string }
const DAY = 86_400_000, MOST_EVENTS = 20_000, MOST_DAYS = 62

/** Windows and Outlook name the zones in a way of their own. */
const WINDOWS: Record<string, string> = {
  'utc': 'UTC', 'gmt standard time': 'Europe/London', 'greenwich standard time': 'Atlantic/Reykjavik', 'w. europe standard time': 'Europe/Berlin', 'romance standard time': 'Europe/Paris', 'central europe standard time': 'Europe/Budapest', 'central european standard time': 'Europe/Warsaw', 'e. europe standard time': 'Europe/Chisinau', 'fle standard time': 'Europe/Kiev', 'gtb standard time': 'Europe/Bucharest', 'russian standard time': 'Europe/Moscow', 'turkey standard time': 'Europe/Istanbul',
  'w. central africa standard time': 'Africa/Lagos', 'morocco standard time': 'Africa/Casablanca', 'egypt standard time': 'Africa/Cairo', 'south africa standard time': 'Africa/Johannesburg', 'israel standard time': 'Asia/Jerusalem', 'arab standard time': 'Asia/Riyadh', 'arabian standard time': 'Asia/Dubai', 'pakistan standard time': 'Asia/Karachi', 'india standard time': 'Asia/Kolkata', 'se asia standard time': 'Asia/Bangkok', 'china standard time': 'Asia/Shanghai', 'singapore standard time': 'Asia/Singapore', 'tokyo standard time': 'Asia/Tokyo', 'korea standard time': 'Asia/Seoul',
  'aus eastern standard time': 'Australia/Sydney', 'new zealand standard time': 'Pacific/Auckland', 'eastern standard time': 'America/New_York', 'central standard time': 'America/Chicago', 'mountain standard time': 'America/Denver', 'us mountain standard time': 'America/Phoenix', 'pacific standard time': 'America/Los_Angeles', 'atlantic standard time': 'America/Halifax', 'e. south america standard time': 'America/Sao_Paulo', 'argentina standard time': 'America/Buenos_Aires',
}
const clocks = new Map<string, Intl.DateTimeFormat | null>()
function clockOf(zone: string): Intl.DateTimeFormat | null {
  let c = clocks.get(zone)
  if (c === undefined) {
    const real = WINDOWS[zone.toLowerCase()] ?? zone.replace(/^\/[^/]+\/[^/]+\//, '')
    try { c = new Intl.DateTimeFormat('en-US', { timeZone: real, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }) } catch { c = null }
    if (clocks.size > 500) clocks.clear()
    clocks.set(zone, c)
  }
  return c
}
const flat = (w: Wall): number => Date.UTC(w.y, w.m - 1, w.d, w.h, w.i, w.s)
/** How far the clocks of a zone are ahead at this moment. */
function ahead(ms: number, clock: Intl.DateTimeFormat): number {
  const p: Record<string, number> = {}
  for (const x of clock.formatToParts(ms)) if (x.type !== 'literal') p[x.type] = Number(x.value)
  return Date.UTC(p['year']!, p['month']! - 1, p['day']!, p['hour']!, p['minute']!, p['second']!) - Math.floor(ms / 1_000) * 1_000
}
/** The moment at which the clocks there show this. A zone nobody knows, or none, means the clock of this computer. */
function moment(w: Wall, zone: string | null): number {
  const clock = zone ? clockOf(zone) : null
  if (!clock) return new Date(w.y, w.m - 1, w.d, w.h, w.i, w.s).getTime()
  const guess = flat(w), first = guess - ahead(guess, clock)
  return guess - ahead(first, clock)
}
function timeOf(l: Line | undefined, value = l?.value): Time | null {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value?.trim() ?? '')
  if (!l || !m) return null
  const [y, mo, d, h, i, s] = m.slice(1, 7).map((x) => Number(x ?? 0)) as [number, number, number, number, number, number]
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || i > 59) return null
  return { wall: { y, m: mo, d, h, i, s }, zone: m[7] ? 'UTC' : m[4] === undefined ? null : l.params.get('TZID') ?? null, allDay: m[4] === undefined }
}
function lengthOf(text: string | undefined): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text?.trim() ?? '')
  return !m || m[1] === '-' ? null : (Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0)) * DAY + Number(m[4] ?? 0) * 3_600_000 + Number(m[5] ?? 0) * 60_000 + Number(m[6] ?? 0) * 1_000
}
const said = (text: string | undefined, most: number): string => (text ?? '').replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? ' ' : c)).replace(/\s+/g, ' ').trim().slice(0, most)

function lineOf(raw: string): Line | null {
  let quoted = false, end = -1
  for (let i = 0; i < raw.length; i++) { const c = raw[i]; if (c === '"') quoted = !quoted; else if (c === ':' && !quoted) { end = i; break } }
  if (end < 1) return null
  const [name = '', ...params] = raw.slice(0, end).match(/(?:"[^"]*"|[^;"])+/g) ?? []
  return { name: name.toUpperCase(), params: new Map(params.map((p) => { const i = p.indexOf('='); return [p.slice(0, i).toUpperCase(), p.slice(i + 1).replace(/^"|"$/g, '')] as const })), value: raw.slice(end + 1) }
}

const NAMES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
interface Rule { freq: string; every: number; count: number | null; until: Time | null; days: { n: number; day: number }[]; dates: number[]; months: number[]; places: number[]; week: number }
function ruleOf(l: Line): Rule | null {
  const p = new Map(l.value.toUpperCase().split(';').map((x) => { const [k = '', v = ''] = x.split('='); return [k.trim(), v.trim()] as const })), numbers = (k: string): number[] => (p.get(k) ?? '').split(',').filter(Boolean).map(Number).filter(Number.isInteger)
  const freq = p.get('FREQ') ?? ''
  // By the hour, or by the number of the week: nobody meets like that, so only the first one is shown.
  if (!/^(DAILY|WEEKLY|MONTHLY|YEARLY)$/.test(freq) || ['BYWEEKNO', 'BYYEARDAY', 'BYHOUR', 'BYMINUTE'].some((k) => p.has(k))) return null
  const count = Number(p.get('COUNT')), until = p.has('UNTIL') ? timeOf({ ...l, value: p.get('UNTIL')! }) : null
  return {
    freq, every: Math.max(1, Math.floor(Number(p.get('INTERVAL') ?? 1)) || 1), count: p.has('COUNT') && Number.isInteger(count) ? Math.max(1, count) : null, until, dates: numbers('BYMONTHDAY'), months: numbers('BYMONTH'), places: numbers('BYSETPOS'), week: Math.max(0, NAMES.indexOf(p.get('WKST') ?? 'MO')),
    days: (p.get('BYDAY') ?? '').split(',').flatMap((x) => { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x.trim()); return m ? [{ n: Number(m[1] ?? 0), day: NAMES.indexOf(m[2]!) }] : [] }),
  }
}
/** The days of one month that a rule by the month or by the year means. */
function inMonth(r: Rule, y: number, m: number, start: Wall): number[] {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate(), first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), out: number[] = []
  for (let d = 1; d <= last; d++) {
    const day = (first + d - 1) % 7, date = !r.dates.length || r.dates.some((x) => (x < 0 ? last + 1 + x : x) === d)
    const week = !r.days.length || r.days.some((x) => x.day === day && (!x.n || (x.n > 0 ? Math.ceil(d / 7) === x.n : Math.ceil((last - d + 1) / 7) === -x.n)))
    if (r.dates.length || r.days.length ? date && week : d === start.d) out.push(d)
  }
  return r.places.length ? out.filter((_, i) => r.places.includes(i + 1) || r.places.includes(i - out.length)) : out
}
/** Whether it happens on this day. Days are counted without any zone here. */
function falls(r: Rule, day: number, first: number, start: Wall): boolean {
  if (day === first) return true
  if (day < first) return false
  const at = new Date(day), m = at.getUTCMonth() + 1, y = at.getUTCFullYear(), d = at.getUTCDate(), w = at.getUTCDay(), mine = !r.months.length || r.months.includes(m)
  if (r.freq === 'DAILY') return mine && ((day - first) / DAY) % r.every === 0 && (!r.days.length || r.days.some((x) => x.day === w)) && (!r.dates.length || inMonth({ ...r, days: [], places: [] }, y, m, start).includes(d))
  if (r.freq === 'WEEKLY') { const week = (t: number): number => Math.floor((t / DAY + 4 - r.week) / 7); return mine && (week(day) - week(first)) % r.every === 0 && (r.days.length ? r.days.some((x) => x.day === w) : w === new Date(first).getUTCDay()) }
  if (r.freq === 'MONTHLY') return mine && ((y - start.y) * 12 + m - start.m) % r.every === 0 && inMonth(r, y, m, start).includes(d)
  return (y - start.y) % r.every === 0 && (r.months.length ? r.months.includes(m) : m === start.m) && inMonth(r, y, m, start).includes(d)
}

export const isCalendar = (text: string): boolean => /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text.slice(0, 200))
/** What it calls itself. */
export const calendarName = (text: string): string => said(/^X-WR-CALNAME[^:\r\n]*:([^\r\n]*)/im.exec(text.slice(0, 20_000))?.[1], 60)

/** Everything between two moments, with what comes again and again, sorted by time. */
export function eventsBetween(text: string, from: number, to: number, calendar = ''): DayEvent[] {
  const raw: Map<string, Line[]>[] = []
  let one: Map<string, Line[]> | null = null, deep = 0
  for (const row of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const l = lineOf(row)
    if (!l) continue
    const what = l.value.trim().toUpperCase()
    if (l.name === 'BEGIN') { if (one) deep++; else if (what === 'VEVENT') { one = new Map(); deep = 0 } continue }
    if (l.name === 'END') { if (one && !deep) { raw.push(one); one = null; if (raw.length >= MOST_EVENTS) break } else if (deep) deep--; continue }
    // An alarm inside an event has lines of its own.
    if (one && !deep) one.set(l.name, [...one.get(l.name) ?? [], l])
  }
  const get = (e: Map<string, Line[]>, name: string): Line | undefined => e.get(name)?.[0], idOf = (e: Map<string, Line[]>): string => get(e, 'UID')?.value.trim() ?? ''
  // One of a row that was moved or called off stands there as an event of its own.
  const moved = new Set(raw.flatMap((e) => { const t = timeOf(get(e, 'RECURRENCE-ID')); return t && idOf(e) ? [`${idOf(e)} ${moment(t.wall, t.zone)}`] : [] }))
  const out: (DayEvent & { ms: number })[] = []
  for (const e of raw) {
    const start = timeOf(get(e, 'DTSTART'))
    if (!start || /^CANCELLED$/i.test(get(e, 'STATUS')?.value.trim() ?? '')) continue
    const end = timeOf(get(e, 'DTEND')), first = moment(start.wall, start.zone), again = !e.has('RECURRENCE-ID'), long = lengthOf(get(e, 'DURATION')?.value)
    // Whole days are counted as days, because one of them can have 23 or 25 hours.
    const days = start.allDay ? Math.max(1, end ? Math.round((flat(end.wall) - flat(start.wall)) / DAY) : Math.round((long ?? DAY) / DAY)) : 0, lasts = days ? days * DAY : Math.max(0, end ? moment(end.wall, end.zone) - first : long ?? 0)
    const put = (wall: Wall): void => {
      const ms = moment(wall, start.zone), over = days ? moment({ ...wall, d: wall.d + days }, null) : ms + lasts
      if (ms >= to || (over > ms ? over <= from : ms < from)) return
      if (again && (skip.has(ms) || moved.has(`${idOf(e)} ${ms}`))) return
      const where = said(get(e, 'LOCATION')?.value, 200)
      out.push({ ms, title: said(get(e, 'SUMMARY')?.value, 200) || 'Without a title', at: new Date(ms).toISOString(), ...(over > ms ? { until: new Date(over).toISOString() } : {}), ...(days ? { allDay: true } : {}), ...(where ? { where } : {}), from: calendar })
    }
    const skip = new Set((e.get('EXDATE') ?? []).flatMap((l) => l.value.split(',').flatMap((v) => { const t = timeOf(l, v); return t ? [moment(t.wall, t.zone)] : [] }))), line = get(e, 'RRULE'), rule = again && line ? ruleOf(line) : null
    if (!rule) { put(start.wall); for (const l of again ? e.get('RDATE') ?? [] : []) for (const v of l.value.split(',')) { const t = timeOf(l, v.split('/')[0]); if (t) put(t.wall) } continue }
    const day0 = Date.UTC(start.wall.y, start.wall.m - 1, start.wall.d), low = Math.floor((from - Math.min(lasts, MOST_DAYS * DAY)) / DAY) * DAY - 2 * DAY, high = to + 2 * DAY, stop = rule.until ? (rule.until.allDay ? flat(rule.until.wall) : moment(rule.until.wall, rule.until.zone)) : Infinity
    let n = 0
    // Only a rule with a number has to be counted from its beginning.
    for (let day = rule.count ? day0 : Math.max(day0, low), steps = 0; day <= high && steps < 40_000; day += DAY, steps++) {
      if (!falls(rule, day, day0, start.wall)) continue
      if (rule.count && ++n > rule.count) break
      const at = new Date(day), wall = { ...start.wall, y: at.getUTCFullYear(), m: at.getUTCMonth() + 1, d: at.getUTCDate() }
      if ((rule.until?.allDay ? day : moment(wall, start.zone)) > stop) break
      if (day >= low) put(wall)
    }
  }
  return out.sort((a, b) => a.ms - b.ms || a.title.localeCompare(b.title)).map(({ ms: _, ...e }) => e)
}
