import { dayOf, type DayEvent } from '@app/shared'

/** Words that say nothing about what a meeting is about, in English, German and French. Written without capitals and accents. */
const EMPTY = new Set(`january february march april june july august september october november december januar februar marz mai juni juli oktober dezember janvier fevrier mars avril juin juillet aout septembre octobre novembre decembre
  monday tuesday wednesday thursday friday saturday sunday montag dienstag mittwoch donnerstag freitag samstag sonntag lundi mardi mercredi jeudi vendredi samedi dimanche
  meeting call talk with about from this that next week today tomorrow sync appointment discussion review besprechung termin gesprach treffen anruf uber nachste woche heute morgen reunion appel avec propos pour rendez vous prochaine semaine demain`.split(/\s+/))
export const meaning = (title: string): string[] => [...new Set(title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && /\p{L}/u.test(w) && !EMPTY.has(w)))]
const dayFor = (at: string): string => (/^\d{4}-\d\d-\d\d$/.test(at) ? at : dayOf(new Date(at)))

/** Whether this appointment is the one a followed thing is for. In doubt it is not. */
export function meets(thing: { title: string; due: string | null }, e: DayEvent): boolean {
  if (e.allDay) return false
  const a = meaning(thing.title), b = meaning(e.title)
  if (!a.length || !b.length) return false
  const shared = a.filter((w) => b.includes(w)).length
  return shared === a.length || shared === b.length || (shared > 0 && !!thing.due && dayFor(thing.due) === dayFor(e.at))
}
