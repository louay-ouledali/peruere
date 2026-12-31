import { icsFold as fold, icsText as said } from '@app/shared'
import type { PlanRow } from './written.ts'

interface Appointment { title: string; /** 2026-12-29 */ day: string; /** 14:00. Missing: the whole day. */ time?: string; text: string }
const next = (day: string, by: number): string => { const [y, m, d] = day.split('-').map(Number), t = new Date(Date.UTC(y!, m! - 1, d! + by)); return t.toISOString().slice(0, 10) }
const flat = (s: string): string => s.replaceAll('-', '').replaceAll(':', '')
/** One hour later, on the same day at the latest. */
export const hourLater = (time: string): string => { const [h, m] = time.split(':').map(Number); return h! >= 23 ? '23:59' : `${String(h! + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}` }
/** Appointments as a file every calendar can read (iCalendar, RFC 5545). A time counts on the clock of whoever opens it. */
export function calendarFile(all: Appointment[], o: { now: Date; id: () => string; from: string }): string {
  const stamp = `${o.now.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${o.from}//EN`, ...all.flatMap((a) => ['BEGIN:VEVENT', `UID:${o.id()}`, `DTSTAMP:${stamp}`,
    ...(a.time ? [`DTSTART:${flat(a.day)}T${flat(a.time)}00`, `DTEND:${flat(a.day)}T${flat(hourLater(a.time))}00`] : [`DTSTART;VALUE=DATE:${flat(a.day)}`, `DTEND;VALUE=DATE:${flat(next(a.day, 1))}`]),
    `SUMMARY:${said(a.title)}`, ...(a.text ? [`DESCRIPTION:${said(a.text)}`] : []), 'END:VEVENT']), 'END:VCALENDAR', ''].map(fold).join('\r\n')
}
/** A plan as appointments: one for all of it, or one day for each heading, one after the other. */
export function appointments(rows: PlanRow[], o: { title: string; day: string; time?: string; days: boolean }): Appointment[] {
  const parts: { title: string; steps: string[] }[] = []
  for (const r of rows) { if (r.head) parts.push({ title: r.text, steps: [] }); else { if (!parts.length) parts.push({ title: o.title, steps: [] }); parts.at(-1)!.steps.push(`${r.done ? '[x] ' : '- '}${r.text.replaceAll('\n', '\n  ')}`) } }
  const time = o.time ? { time: o.time } : {}
  if (o.days && parts.length > 1) return parts.map((p, i) => ({ title: p.title, day: next(o.day, i), ...time, text: p.steps.join('\n') }))
  return [{ title: o.title, day: o.day, ...time, text: parts.map((p) => [p.title === o.title ? '' : p.title, ...p.steps].filter(Boolean).join('\n')).join('\n\n') }]
}
const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
/** The day a plan most likely begins: the next one of that name when its first heading names a day of the week, or today. */
export function firstDay(rows: PlanRow[] | undefined, now: Date): string {
  const at = WEEK.findIndex((d) => new RegExp(`\\b${d}\\b`, 'i').test(rows?.find((r) => r.head)?.text ?? '')), on = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (at < 0 ? 0 : (at - now.getDay() + 7) % 7))
  return `${on.getFullYear()}-${String(on.getMonth() + 1).padStart(2, '0')}-${String(on.getDate()).padStart(2, '0')}`
}
