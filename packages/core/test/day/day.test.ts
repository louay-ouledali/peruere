import { afterEach, describe, expect, it } from 'vitest'
import { eventsBetween, isCalendar } from '../../src/day/calendar.ts'
import { DayPage, type DayOptions, type KeptDay } from '../../src/day/day.ts'
import type { Got } from '../../src/web/net.ts'

const cal = (...events: string[][]): string => ['BEGIN:VCALENDAR', 'X-WR-CALNAME:Work', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n')
const u = (iso: string): number => Date.parse(iso), at = (text: string, from: string, to: string): string[] => eventsBetween(text, u(from), u(to)).map((e) => e.at.slice(0, 16))

describe('a calendar', () => {
  it('keeps the clock of its own place when summer time changes', () => {
    const c = cal(['UID:a', 'SUMMARY:Team', 'DTSTART;TZID=Europe/Berlin:20260323T090000', 'DTEND;TZID=Europe/Berlin:20260323T100000', 'RRULE:FREQ=WEEKLY;BYDAY=MO'])
    expect(at(c, '2026-03-22T00:00Z', '2026-04-05T00:00Z')).toEqual(['2026-03-23T08:00', '2026-03-30T07:00'])
    expect(at(c.replaceAll('Europe/Berlin', '"W. Europe Standard Time"'), '2026-03-22T00:00Z', '2026-03-24T00:00Z')).toEqual(['2026-03-23T08:00'])
  })
  it('leaves out what was called off, and shows a moved one once', () => {
    const c = cal(['UID:a', 'SUMMARY:Run', 'DTSTART:20260105T070000Z', 'RRULE:FREQ=DAILY;COUNT=5', 'EXDATE:20260106T070000Z'], ['UID:a', 'SUMMARY:Run later', 'RECURRENCE-ID:20260107T070000Z', 'DTSTART:20260107T180000Z'], ['UID:b', 'STATUS:CANCELLED', 'DTSTART:20260105T080000Z'])
    expect(at(c, '2026-01-01T00:00Z', '2026-02-01T00:00Z')).toEqual(['2026-01-05T07:00', '2026-01-07T18:00', '2026-01-08T07:00', '2026-01-09T07:00'])
  })
  it('knows the last Friday, every second week, and an end', () => {
    expect(at(cal(['DTSTART:20260130T100000Z', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR']), '2026-02-01T00:00Z', '2026-04-01T00:00Z')).toEqual(['2026-02-27T10:00', '2026-03-27T10:00'])
    expect(at(cal(['DTSTART:20260106T100000Z', 'RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20260203T100000Z']), '2026-01-01T00:00Z', '2026-03-01T00:00Z')).toEqual(['2026-01-06T10:00', '2026-01-20T10:00', '2026-02-03T10:00'])
    expect(at(cal(['DTSTART:20240229T100000Z', 'RRULE:FREQ=YEARLY']), '2026-01-01T00:00Z', '2029-01-01T00:00Z')).toEqual(['2028-02-29T10:00'])
  })
  it('reads folded lines, whole days and what already began, and no alarm', () => {
    const [e, ...more] = eventsBetween(cal(['SUMMARY:Trip\\, with', '  Ana', 'DTSTART;VALUE=DATE:20260110', 'DTEND;VALUE=DATE:20260113', 'BEGIN:VALARM', 'SUMMARY:No', 'END:VALARM']), new Date(2026, 0, 12).getTime(), new Date(2026, 0, 13).getTime(), 'Work')
    expect(more).toEqual([]); expect(e).toMatchObject({ title: 'Trip, with Ana', allDay: true, from: 'Work' }); expect(isCalendar('<html>')).toBe(false)
  })
})

const open: DayPage[] = []
afterEach(() => { for (const d of open.splice(0)) d.close() })
const got = (text: string, status = 200): Got => ({ address: '', status, type: '', charset: null, data: Buffer.from(text), cut: false, retryAfter: null }), soon = (): Promise<void> => new Promise((r) => setTimeout(r, 10))
const make = (more: Partial<DayOptions> = {}): { d: DayPage; asked: string[]; kept: () => KeptDay | null } => {
  let kept: KeptDay | null = null
  const asked: string[] = [], d = new DayPage({ read: () => kept, write: (k) => { kept = structuredClone(k) }, onChange: () => {}, get: async (a) => { asked.push(a); return got(cal(['SUMMARY:Dentist', 'DTSTART:20261229T100000Z'])) }, weather: async () => null, work: () => ({ waits: [], done: [], comes: [] }), now: () => new Date(2026, 11, 29, 8), ...more })
  open.push(d)
  return { d, asked, kept: () => kept }
}
describe('the page of the day', () => {
  it('takes in a calendar, hides its address, and reads it again only when it is old', async () => {
    const x = make(), d = await x.d.add('webcal://example.com/private-abc/basic.ics'); expect(x.asked).toEqual(['https://example.com/private-abc/basic.ics'])
    expect(d.sources).toMatchObject([{ kind: 'calendar', name: 'Work', site: 'example.com' }]); expect(JSON.stringify(d)).not.toContain('private-abc'); expect(d.events).toMatchObject([{ title: 'Dentist' }])
    x.d.get(); expect(x.asked).toHaveLength(1); x.d.get(true); await soon(); expect(x.asked).toHaveLength(2); await expect(x.d.add('https://example.com/private-abc/basic.ics')).rejects.toThrow('already'); expect(x.d.words()).toContain('Dentist')
  })
  it('keeps what it had when the site fails, and says so', async () => {
    let bad = false
    const x = make({ get: async () => (bad ? got('', 500) : got(cal(['SUMMARY:Dentist', 'DTSTART:20261229T100000Z']))) }); await x.d.add('https://example.com/a.ics'); bad = true; x.d.get(true); await soon()
    const d = x.d.get(); expect(d.events).toHaveLength(1); expect(d.sources[0]!.problem).toContain('500'); expect(d.loading).toBe(false)
  })
  it('refuses what is neither a calendar nor a feed, and keeps nothing of it', async () => { const x = make({ get: async () => got('<html>Hello</html>') }); await expect(x.d.add('https://example.com')).rejects.toThrow('no calendar'); expect(x.kept()).toBeNull() })
  it('tells the AI the dates and what went wrong, and reads what is old first', async () => {
    const x = make(); expect(x.d.used).toBe(false); await x.d.add('https://example.com/a.ics'); x.d.place('Nowhere'); expect(x.d.used).toBe(true)
    const told = await x.d.told(); expect(told).toContain('Dentist'); expect(told).toContain('No place called Nowhere was found.'); expect(told).not.toContain('example.com/a.ics')
  })
  it('takes in connected calendars, counts the same appointment once, and shows one that failed', async () => {
    let on = true
    const x = make({ others: { calendars: () => (on ? [{ id: 'caldav', name: 'Calendar server', problem: 'It is away.' }] : []), dates: async () => [
      { title: ' dentist', at: '2026-12-29T10:00:00.000Z', from: 'Calendar server' },
      { title: 'Review', at: '2026-12-30T09:00:00.000Z', from: 'Calendar server' },
      { title: 'Far away', at: '2027-02-01T09:00:00.000Z', from: 'Calendar server' },
    ] } })
    expect(x.d.used).toBe(true); await x.d.add('https://example.com/a.ics')
    expect((await x.d.coming()).map((e) => `${e.title} (${e.from})`)).toEqual(['Dentist (Work)', 'Review (Calendar server)'])
    expect(x.d.get().sources[1]).toEqual({ id: 'caldav', kind: 'calendar', name: 'Calendar server', site: '', service: true, problem: 'It is away.' })
    expect(await x.d.told()).toContain('Calendar server could not be read: It is away.')
    on = false
    expect(x.d.get().events.map((e) => e.title)).toEqual(['Dentist'])
  })
  it('never says that there are no dates while a calendar was not read', async () => {
    let answer: (g: Got) => void = () => {}, slow = false
    const x = make({ get: async () => (slow ? new Promise<Got>((r) => { answer = r }) : got(cal())), others: { calendars: () => (slow ? [{ id: 'caldav', name: 'Calendar server' }] : []), dates: () => new Promise(() => {}) } })
    await x.d.add('https://example.com/a.ics')
    expect(await x.d.told()).toContain('No dates in the next seven days')
    slow = true
    const told = await x.d.told(20)
    expect(told).not.toContain('No dates in the next seven days'); expect(told).toContain('No dates are known yet.'); expect(told).toContain('Calendar server is still being read.'); expect(told).not.toContain('Work is still')
    answer(got(cal()))
    // After a new start nothing is read yet. A site that is away makes that visible for the look back too.
    const again = make({ read: () => x.kept(), get: async () => got('', 500) })
    expect(await again.d.between(0, Date.now())).toEqual({ events: [], failed: ['Work'] }); expect(await again.d.told()).toContain('so don’t say that a date isn’t there')
    // What was read before a fault is told with its time.
    let bad = false
    const y = make({ get: async () => (bad ? got('', 500) : got(cal(['SUMMARY:Dentist', 'DTSTART:20261229T100000Z']))) }); await y.d.add('https://example.com/a.ics'); bad = true; y.d.get(true); await soon()
    expect(await y.d.told()).toMatch(/Work could not be read: .*500\. What stands here of it is from Tuesday 08:00\./)
  })
  it('says when no place has the name', async () => { const x = make(); x.d.place('Nowhere'); await soon(); expect(x.d.get()).toMatchObject({ place: 'Nowhere', weatherProblem: 'No place called Nowhere was found.', loading: false }) })
})
