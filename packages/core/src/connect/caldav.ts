import { randomUUID } from 'node:crypto'
import { dayOf, icsFold, icsText, type DayEvent } from '@app/shared'
import { eventsBetween } from '../day/calendar.ts'
import { item, span } from './calendar.ts'
import { asked, MANY, type Ends } from './door.ts'
import { GLANCE, nextOf } from './glance.ts'
import { when } from './common.ts'
import { SaidNo, type Brought, type Item, type Line } from './line.ts'

/** CalDAV (RFC 4791) over WebDAV, for Nextcloud and any other server. Appointments are read and added, never changed or deleted. */
const DAY = 86_400_000
const SIGNS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
const spelled = (t: string): string => t.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (_, d: string, h: string, n: string) => (n ? SIGNS[n.toLowerCase()]! : String.fromCodePoint(Math.min(d ? Number(d) : parseInt(h, 16), 0x10ffff))))
/** What stands in every element of this name, whatever the server calls the part of the language it is from. */
export const inside = (xml: string, name: string): string[] => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?(?<!/)>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'g'))].map((m) => m[1]!)
export const first = (xml: string, name: string): string => spelled(inside(xml, name)[0]?.replace(/^<!\[CDATA\[|\]\]>$/g, '') ?? '')
export const has = (xml: string, name: string): boolean => new RegExp(`<(?:[\\w-]+:)?${name}[\\s/>]`).test(xml)
export const ask = (props: string): string => `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>`
const stamp = (d: Date): string => `${d.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`
/** An appointment, with a number of its own kind beside folders and files. */
const eventItem = (e: DayEvent): Item => { const x = item(e); return { ...x, id: `e:${x.id}` } }

export type Send = (url: string, method: 'GET' | 'PUT' | 'PROPFIND' | 'REPORT', signal: AbortSignal, o?: { body?: string; headers?: Record<string, string>; fine?: number[] }) => Promise<{ status: number; text: string }>
/** Every request with the name and the app password, to the server the user typed. */
export const sender = (name: string, e: Ends): Send => async (url, method, signal, o = {}) => {
  const authorization = `Basic ${Buffer.from(`${e.user}:${await e.key()}`).toString('base64')}`
  return asked(name, e.fetch, url, { method, headers: { authorization, ...o.headers }, ...(o.body !== undefined ? { body: Buffer.from(o.body) } : {}), signal, ...(o.fine ? { fine: o.fine } : {}) })
}

/** The calendars of this user. `root` is where the question who they are goes. */
export class Calendars {
  #name: string
  #send: Send
  #e: Ends
  #root: () => Promise<string>
  constructor(name: string, send: Send, e: Ends, root: () => Promise<string>) { this.#name = name; this.#send = send; this.#e = e; this.#root = root }
  /** A way the server named, on the server the user typed and nowhere else. */
  async #named(href: string): Promise<string> {
    const base = new URL(await this.#e.address()), at = new URL(href, base)
    if (!href || at.origin !== base.origin) throw new Error(`${this.#name} named an address that isn't its own.`)
    return at.href
  }
  /** The way the standard finds them: who am I, where are my calendars, which are there. */
  async all(signal: AbortSignal): Promise<{ url: string; name: string }[]> {
    const find = (url: string, props: string, depth: '0' | '1') => this.#send(url, 'PROPFIND', signal, { body: ask(props), headers: { depth, 'content-type': 'application/xml; charset=utf-8' } })
    const who = await find(await this.#root(), '<d:current-user-principal/>', '0'), principal = first(inside(who.text, 'current-user-principal')[0] ?? '', 'href')
    if (!principal) throw new SaidNo(`${this.#name} shows no calendar at this address. Enter the address the server gives for calendar programs.`)
    const where = await find(await this.#named(principal), '<c:calendar-home-set/>', '0'), home = first(inside(where.text, 'calendar-home-set')[0] ?? '', 'href')
    const all = await find(await this.#named(home), '<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/>', '1')
    const found: { url: string; name: string }[] = []
    for (const x of inside(all.text, 'response')) if (has(inside(x, 'resourcetype')[0] ?? '', 'calendar') && /name=["']VEVENT["']/.test(x)) found.push({ url: (await this.#named(first(x, 'href'))).replace(/\/?$/, '/'), name: first(x, 'displayname').slice(0, 60) })
    return found
  }
  async events(i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const time = span(i, this.#e.now()), events = await this.between(time.from, time.to, signal)
    return { items: events.slice(0, 40).map(eventItem), ...(events.length > 40 ? { text: `${events.length} appointments, the first 40 are here.` } : {}) }
  }
  /** Everything between two moments, the earliest first. */
  async between(start: number, end: number, signal: AbortSignal): Promise<DayEvent[]> {
    const from = new Date(start), to = new Date(end), events: DayEvent[] = []
    const query = `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from)}" end="${stamp(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`
    for (const c of (await this.all(signal)).slice(0, 8)) {
      const r = await this.#send(c.url, 'REPORT', signal, { body: query, headers: { depth: '1', 'content-type': 'application/xml; charset=utf-8' } })
      events.push(...eventsBetween(inside(r.text, 'calendar-data').map((x) => spelled(x.replace(/^<!\[CDATA\[|\]\]>$/g, ''))).join('\n'), from.getTime(), to.getTime(), c.name))
    }
    return events.sort((a, b) => a.at.localeCompare(b.at))
  }
  async add(i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const start = when(i['start']!), end = i['end'] ? when(i['end']) : null
    if (end && end.day !== start.day) throw new SaidNo('Give both start and end a time, or both only a day.')
    const to = end ? (end.day ? new Date(end.at.getTime() + DAY) : end.at) : new Date(start.at.getTime() + (start.day ? DAY : 3_600_000))
    if (to <= start.at) throw new SaidNo('The end is before the start.')
    const all = await this.all(signal), c = all.find((x) => /\/personal\/$/.test(x.url)) ?? all[0]
    if (!c) throw new SaidNo('There is no calendar there to add it to.')
    const uid = randomUUID(), date = (d: Date): string => dayOf(d).replaceAll('-', '')
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Peruere//EN', 'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp(new Date(this.#e.now()))}`,
      ...(start.day ? [`DTSTART;VALUE=DATE:${date(start.at)}`, `DTEND;VALUE=DATE:${date(to)}`] : [`DTSTART:${stamp(start.at)}`, `DTEND:${stamp(to)}`]),
      `SUMMARY:${icsText(i['title']!)}`, ...(i['text'] ? [`DESCRIPTION:${icsText(i['text'].slice(0, MANY))}`] : []), 'END:VEVENT', 'END:VCALENDAR', ''].map(icsFold).join('\r\n')
    await this.#send(`${c.url}${uid}.ics`, 'PUT', signal, { body: ics, headers: { 'if-none-match': '*', 'content-type': 'text/calendar; charset=utf-8' } })
    return {}
  }
}

/** A calendar server of any kind, by its address, the name and an app password. */
export class CalDav implements Line {
  #calendars: Calendars
  #now: () => number
  async glance(signal: AbortSignal): Promise<string | null> {
    const now = this.#now()
    return nextOf(await this.#calendars.between(now, now + GLANCE.ahead * DAY, signal), now)
  }
  dates(from: number, to: number, signal: AbortSignal): Promise<DayEvent[]> { return this.#calendars.between(from, to, signal) }
  constructor(e: Ends) { this.#now = e.now; this.#calendars = new Calendars('The calendar server', sender('The calendar server', e), e, async () => `${await e.address()}/`) }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }
  call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    if (action === 'list_events') return this.#calendars.events(i, signal)
    if (action === 'add_event') return this.#calendars.add(i, signal)
    return Promise.reject(new SaidNo('The calendar server can\'t do that here.'))
  }
}
