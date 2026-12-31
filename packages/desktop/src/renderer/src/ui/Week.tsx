import type { ReactNode } from 'react'
import { dayAfter, dayOf, nextTime, timeOf, type Schedule } from '@app/shared'
import { into } from '../lib/store.ts'

/** What comes in the next seven days, from today on. One that runs many times a day stands there once. */
export function comes(all: Schedule[], now: Date): { day: string; at: { id: string; title: string; time: string; more: number }[] }[] {
  const days = Array.from({ length: 7 }, (_, i) => ({ day: dayAfter(dayOf(now), i), at: [] as { id: string; title: string; time: string; more: number }[] }))
  for (const s of all) {
    if (!s.on || s.begins || s.problem) continue
    for (const d of days) {
      // Only the first time of a day is looked for one by one, and the others are counted up to a dozen.
      const [y, m, dd] = d.day.split('-').map(Number), start = new Date(y!, m! - 1, dd!, 0, 0, 0, -1)
      let t = nextTime(s.when, start < now ? now : start), more = -1, first: Date | null = null
      for (; t && dayOf(t) === d.day && more < 12; t = nextTime(s.when, t)) { first ??= t; more++ }
      if (first) d.at.push({ id: s.id, title: s.title, time: timeOf(first), more })
    }
  }
  for (const d of days) d.at.sort((a, b) => a.time.localeCompare(b.time))
  return days
}
const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function Week({ all }: { all: Schedule[] }): ReactNode {
  const days = comes(all, new Date())
  if (!days.some((d) => d.at.length)) return null
  return (
    <ol className="week" aria-label="The next seven days">
      {days.map((d, i) => { const [y, m, dd] = d.day.split('-').map(Number); return (
        <li key={d.day}>
          <b>{i ? NAMES[new Date(y!, m! - 1, dd!).getDay()] : 'Today'}</b><i>{dd}</i>
          {d.at.slice(0, 3).map((a) => <button key={a.id} type="button" title={a.title} onClick={() => into(a.id)}><small>{a.more > 0 ? `${a.time}, then more` : a.time}</small>{a.title}</button>)}
          {d.at.length > 3 && <small>{d.at.length - 3} more</small>}
        </li>
      ) })}
    </ol>
  )
}
