import { dayOf, timeOf, type DayEvent } from '@app/shared'

/** What is new at a service, in one short line for the user. Each line that can tell it with a small read has a `glance`. */
export const GLANCE = { seconds: 4, kept: 5 * 60_000, /** Days ahead in which the next appointment is looked for. */ ahead: 7, /** Things that are counted one by one. Beyond that it says "More than". */ most: 20, title: 60 }
const DAY = 86_400_000

/** null when there is nothing, so no line stands there. */
export function counted(n: number, words: (n: string) => string, most = Infinity): string | null {
  if (!Number.isFinite(n) || n < 1) return null
  return words(n > most ? `More than ${most}` : String(Math.floor(n)))
}

/** The next appointment, with its title and when it is. An appointment that runs already is not the next one. */
export function nextOf(events: readonly DayEvent[], now: number): string | null {
  const today = dayOf(new Date(now)), e = events.filter((x) => (x.allDay ? dayOf(new Date(x.at)) >= today : Date.parse(x.at) >= now)).sort((a, b) => a.at.localeCompare(b.at))[0]
  if (!e) return null
  // Somebody else may have written the title, by sending an invitation.
  const title = e.title.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, GLANCE.title) || 'An appointment'
  const at = new Date(e.at), day = dayOf(at)
  const which = day === today ? '' : day === dayOf(new Date(now + DAY)) ? 'tomorrow' : at.toLocaleDateString('en-US', { weekday: 'long' })
  const when = [which || (e.allDay ? 'today' : ''), e.allDay ? '' : timeOf(at)].filter(Boolean).join(' ')
  return `Next: ${title}, ${when}`
}
