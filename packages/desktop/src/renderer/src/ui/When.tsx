import type { ReactNode } from 'react'
import { dayAfter, dayOf, nextTimes, SCHEDULE_LIMITS, weekdayOf, wrongTimes, type When } from '@app/shared'
import { momentText, whenText } from '../lib/times.ts'
import { TimeField } from './TimeField.tsx'

/** How often, with the number of days, weeks or months between two. */
const OFTEN: { kind: When['kind']; every?: number }[] = [{ kind: 'once' }, { kind: 'minutes' }, { kind: 'days', every: 1 }, { kind: 'days', every: 2 }, { kind: 'weeks', every: 1 }, { kind: 'weeks', every: 2 }, { kind: 'months', every: 1 }, { kind: 'months', every: 3 }, { kind: 'months', every: 6 }, { kind: 'months', every: 12 }]
const often = (kind: When['kind'], every = 1): string => {
  if (kind === 'days') return every === 1 ? 'Every day' : `Every ${every} days`
  if (kind === 'weeks') return every === 1 ? 'Every week' : `Every ${every} weeks`
  if (kind === 'months') return every === 12 ? 'Every year' : every === 1 ? 'Every month' : `Every ${every} months`
  return kind === 'once' ? 'Once' : 'Through the day'
}
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const PACES = [5, 10, 15, 30, 60, 120, 180, 240, 360, 480]
const pace = (n: number): string => (n < 60 ? `${n} minutes` : n === 60 ? 'hour' : n % 60 ? `${n} minutes` : `${n / 60} hours`)

export const usualWhen = (now = new Date()): When => ({ kind: 'days', every: 1, start: dayOf(now), times: ['08:00'] })
const timesIn = (w: When): string[] => (w.kind === 'once' ? [w.time] : w.kind === 'minutes' ? [w.from] : w.times)
/** Another kind of times keeps the time that was chosen. */
function turned(w: When, kind: When['kind'], every: number, now: Date): When {
  if (w.kind === kind && 'start' in w) return { ...w, every }
  const times = timesIn(w), start = dayOf(now), until = w.until ? { until: w.until } : {}
  if (kind === 'once') return { kind, day: nextTimes({ kind: 'days', every: 1, start, times: times.slice(0, 1) }, now, 1).map(dayOf)[0] ?? dayAfter(start), time: times[0] ?? '08:00' }
  if (kind === 'minutes') return { kind, every: 60, from: times[0] ?? '08:00', to: (times[0] ?? '08:00') < '18:00' ? '18:00' : '23:59', ...until }
  if (kind === 'weeks') return { kind, every, start, times, weekdays: [weekdayOf(start)], ...until }
  if (kind === 'months') return { kind, every, start, times, days: [Number(start.slice(8))], ...until }
  return { kind, every, start, times, ...until }
}
/** The next times in words, or what is wrong. */
export function whenWords(w: When, now = new Date()): { text: string; wrong: boolean } {
  const wrong = wrongTimes(w, now)
  if (wrong) return { text: wrong, wrong: true }
  const [first, second] = nextTimes(w, now, 2)
  return { text: `${whenText(w, now)}. The next one is ${momentText(first!, now)}${second ? `, then ${momentText(second, now)}` : ''}.`, wrong: false }
}

export function WhenFields({ when: w, onChange }: { when: When; onChange: (w: When) => void }): ReactNode {
  const now = new Date(), words = whenWords(w, now)
  const step = 'start' in w ? w.every : 1, all = OFTEN.some((o) => o.kind === w.kind && (o.every ?? 1) === step) ? OFTEN : [...OFTEN, { kind: w.kind, every: step }]
  const time = (value: string, name: string, set: (t: string) => void): ReactNode => <TimeField label={name} value={value} onChange={set} />
  const weekdays = (on: number[], set: (d: number[]) => void): ReactNode => <span className="weekdays" role="group" aria-label="Days of the week">{DAYS.map((d, i) => <button key={d} type="button" aria-pressed={on.includes(i + 1)} aria-label={FULL[i]} onClick={() => set(on.includes(i + 1) ? on.filter((x) => x !== i + 1) : [...on, i + 1].sort())}>{d}</button>)}</span>
  return (
    <div className="when">
      <div className="when-line">
        <select className="field" aria-label="How often" value={`${w.kind} ${step}`} onChange={(e) => { const [kind, n] = e.target.value.split(' '); onChange(turned(w, kind as When['kind'], Number(n), now)) }}>{all.map((o) => <option key={`${o.kind} ${o.every ?? 1}`} value={`${o.kind} ${o.every ?? 1}`}>{often(o.kind, o.every)}</option>)}</select>
        {w.kind === 'once' && <><label>on<input className="field day" type="date" required min={dayOf(now)} value={w.day} aria-label="Day" onChange={(e) => onChange({ ...w, day: e.target.value })} /></label><label>at{time(w.time, 'Time', (t) => onChange({ kind: w.kind, day: w.day, time: t }))}</label></>}
        {w.kind === 'weeks' && weekdays(w.weekdays, (d) => onChange({ ...w, weekdays: d }))}
        {w.kind === 'months' && <label>on<select className="field" aria-label="Day of the month" value={w.days[0] ?? 1} onChange={(e) => onChange({ ...w, days: [Number(e.target.value)] })}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>day {i + 1}</option>)}<option value={-1}>the last day</option></select></label>}
        {w.kind === 'minutes' && <><label>every<select className="field" aria-label="Every how many minutes" value={w.every} onChange={(e) => onChange({ ...w, every: Number(e.target.value) })}>{[...new Set([...PACES, w.every])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{pace(n)}</option>)}</select></label><label>from{time(w.from, 'From', (t) => onChange({ ...w, from: t }))}</label><label>to{time(w.to, 'To', (t) => onChange({ ...w, to: t }))}</label>{weekdays(w.weekdays?.length ? w.weekdays : [1, 2, 3, 4, 5, 6, 7], (d) => onChange({ ...w, weekdays: d.length === 7 ? undefined : d.length ? d : w.weekdays }))}</>}
        {'times' in w && <>{w.times.map((t, i) => <label key={i}>{i ? 'and' : 'at'}{time(t, `Time ${i + 1}`, (x) => onChange({ ...w, times: w.times.map((y, k) => (k === i ? x : y)) }))}{w.times.length > 1 && <button type="button" className="link" onClick={() => onChange({ ...w, times: w.times.filter((_, k) => k !== i) })}>Remove</button>}</label>)}{w.times.length < Math.min(6, SCHEDULE_LIMITS.times) && <button type="button" className="link" onClick={() => onChange({ ...w, times: [...w.times, w.times.includes('18:00') ? '12:00' : '18:00'] })}>Another time</button>}</>}
      </div>
      <p className={words.wrong ? 'failed' : 'soft'} role="status">{words.text}</p>
    </div>
  )
}
