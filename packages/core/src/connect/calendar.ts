import { createHash } from 'node:crypto'
import { dayOf, timeOf, type DayEvent } from '@app/shared'
import { eventsBetween, isCalendar } from '../day/calendar.ts'
import { asked, type Ends } from './door.ts'
import { GLANCE, nextOf } from './glance.ts'
import { when } from './common.ts'
import { Gone, SaidNo, type Brought, type Item, type Line } from './line.ts'

const DAY = 86_400_000
const NAME = 'The calendar'

/** A calendar by its secret address, as almost every calendar gives one out (iCalendar, RFC 5545). Only read. The key is the address. */
export class CalendarLink implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  /** Everything between two moments. */
  async events(from: number, to: number, signal: AbortSignal): Promise<DayEvent[]> {
    const address = (await this.#e.key()).replace(/^webcals?:\/\//i, 'https://')
    if (!/^https:\/\//i.test(address)) throw new Gone('A calendar address begins with https or webcal. Copy it once more.')
    const r = await asked(NAME, this.#e.fetch, address, { headers: { accept: 'text/calendar' }, signal })
    if (!isCalendar(r.text)) throw new Gone('There is no calendar at this address. Copy the secret address in iCal form from your calendar.')
    return eventsBetween(r.text, from, to)
  }
  dates(from: number, to: number, signal: AbortSignal): Promise<DayEvent[]> { return this.events(from, to, signal) }
  async glance(signal: AbortSignal): Promise<string | null> {
    const now = this.#e.now()
    return nextOf(await this.events(now, now + GLANCE.ahead * DAY, signal), now)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const now = this.#e.now()
    if (action === 'search_events') {
      const words = i['text']!.toLowerCase()
      return { items: (await this.events(now - 180 * DAY, now + 365 * DAY, signal)).filter((e) => `${e.title} ${e.where ?? ''}`.toLowerCase().includes(words)).slice(0, 40).map(item) }
    }
    if (action !== 'list_events') throw new SaidNo(`${NAME} can only be read.`)
    const { from, to } = span(i, now)
    return { items: (await this.events(from, to, signal)).slice(0, 40).map(item) }
  }
}
/** The time that is asked about, out of `start` and `end`. Without them the next two weeks, and with only a day that day. */
export function span(i: Readonly<Record<string, string>>, now: number): { from: number; to: number } {
  const start = i['start'] ? when(i['start']) : null, end = i['end'] ? when(i['end']) : null, from = start ? start.at.getTime() : now
  const to = end ? end.at.getTime() + (end.day ? DAY : 0) : from + (start?.day ? 1 : 14) * DAY
  if (to <= from) throw new SaidNo('The end is before the start.')
  return { from, to }
}
/** An appointment in words, on the clock of the user. */
export function item(e: DayEvent): Item {
  const at = new Date(e.at), until = e.until ? new Date(e.until) : null
  const date = e.allDay ? `${dayOf(at)}, all day` : `${at.toLocaleDateString('en-US', { weekday: 'long' })} ${dayOf(at)} ${timeOf(at)}${until ? ` to ${dayOf(until) === dayOf(at) ? '' : `${dayOf(until)} `}${timeOf(until)}` : ''}`
  const text = [e.from ? `Calendar: ${e.from}` : '', e.where ? `Where: ${e.where}` : ''].filter(Boolean).join('\n')
  return { id: createHash('sha256').update(`${e.at} ${e.title}`).digest('hex').slice(0, 24), title: e.title, date, ...(text ? { text } : {}) }
}
