import { describe, expect, it } from 'vitest'
import { dayText, momentText, nextTime, nextTimes, whenText, wrongTimes, type When } from '../src/index.ts'

const at = (text: string): Date => { const [y, m, d, h, i] = text.split(/[- :]/).map(Number) as [number, number, number, number, number]; return new Date(y, m - 1, d, h, i) }
const show = (d: Date | null): string | null => d && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
/** Saturday, 26 December 2026. */
const NOW = at('2026-12-26 10:30')
const next = (w: When, how = 4): (string | null)[] => nextTimes(w, NOW, how).map(show)

describe('the times of a schedule', () => {
  it('once', () => {
    expect(next({ kind: 'once', day: '2026-12-26', time: '10:31' })).toEqual(['2026-12-26 10:31'])
    expect(next({ kind: 'once', day: '2026-12-26', time: '10:30' })).toEqual([])
  })
  it('every day, with several times and every third day', () => {
    expect(next({ kind: 'days', every: 1, start: '2026-12-01', times: ['18:00', '08:00', '08:00'] })).toEqual(['2026-12-26 18:00', '2026-12-27 08:00', '2026-12-27 18:00', '2026-12-28 08:00'])
    expect(next({ kind: 'days', every: 3, start: '2026-12-25', times: ['08:00'] }, 3)).toEqual(['2026-12-28 08:00', '2026-12-31 08:00', '2027-01-03 08:00'])
    expect(next({ kind: 'days', every: 365, start: '2026-12-25', times: ['08:00'] }, 2)).toEqual(['2027-12-25 08:00', '2028-12-24 08:00'])
    expect(next({ kind: 'days', every: 1, start: '2029-03-01', times: ['08:00'] }, 1)).toEqual(['2029-03-01 08:00'])
  })
  it('on days of the week, also every second week counted from the week it began', () => {
    expect(next({ kind: 'weeks', every: 1, start: '2026-12-26', weekdays: [1, 2, 3, 4, 5], times: ['08:00'] }, 6)).toEqual(['2026-12-28 08:00', '2026-12-29 08:00', '2026-12-30 08:00', '2026-12-31 08:00', '2027-01-01 08:00', '2027-01-04 08:00'])
    expect(next({ kind: 'weeks', every: 2, start: '2026-12-26', weekdays: [1, 6], times: ['12:00'] })).toEqual(['2026-12-26 12:00', '2027-01-04 12:00', '2027-01-09 12:00', '2027-01-18 12:00'])
    expect(next({ kind: 'weeks', every: 52, start: '2026-12-20', weekdays: [7], times: ['12:00'] }, 1)).toEqual(['2027-12-19 12:00'])
  })
  it('on days of the month, where a short month takes its last day once', () => {
    expect(next({ kind: 'months', every: 1, start: '2026-12-26', days: [31, 30, -1], times: ['09:00'] }, 6)).toEqual(['2026-12-30 09:00', '2026-12-31 09:00', '2027-01-30 09:00', '2027-01-31 09:00', '2027-02-28 09:00', '2027-03-30 09:00'])
    expect(next({ kind: 'months', every: 3, start: '2026-11-05', days: [1], times: ['09:00'] }, 3)).toEqual(['2027-02-01 09:00', '2027-05-01 09:00', '2027-08-01 09:00'])
    expect(next({ kind: 'months', every: 12, start: '2024-02-01', days: [29], times: ['09:00'] }, 2)).toEqual(['2027-02-28 09:00', '2028-02-29 09:00'])
  })
  it('through the day', () => {
    expect(next({ kind: 'minutes', every: 45, from: '09:00', to: '11:20' })).toEqual(['2026-12-26 11:15', '2026-12-27 09:00', '2026-12-27 09:45', '2026-12-27 10:30'])
    expect(next({ kind: 'minutes', every: 60, from: '08:15', to: '12:00', weekdays: [6] })).toEqual(['2026-12-26 11:15', '2027-01-02 08:15', '2027-01-02 09:15', '2027-01-02 10:15'])
  })
  it('stops after the last day', () => {
    expect(next({ kind: 'days', every: 1, start: '2026-12-01', times: ['08:00'], until: '2026-12-28' })).toEqual(['2026-12-27 08:00', '2026-12-28 08:00'])
  })
  it('a change of the clocks loses no day and doubles none', () => {
    // Whatever the time zone of this computer is: one time each day, always later than the one before.
    let t: Date | null = at('2026-01-01 00:00')
    const w: When = { kind: 'days', every: 1, start: '2026-01-01', times: ['02:30'] }, days = new Set<string>()
    for (let i = 0; i < 730; i++) { const n: Date | null = nextTime(w, t!); expect(n! > t!).toBe(true); t = n; days.add(show(t)!.slice(0, 10)) }
    expect(days.size).toBe(730)
  })
  it('says what is wrong in a sentence', () => {
    const wrong = (w: When): string | null => wrongTimes(w, NOW)
    expect(wrong({ kind: 'once', day: '2026-12-27', time: '08:00' })).toBe(null)
    expect(wrong({ kind: 'once', day: '2026-12-26', time: '08:00' })).toBe('This time has passed.')
    expect(wrong({ kind: 'once', day: '2027-02-30', time: '08:00' })).toBe('This day does not exist.')
    expect(wrong({ kind: 'once', day: '2027-02-20', time: '24:00' })).toBe('This time does not exist.')
    expect(wrong({ kind: 'minutes', every: 1, from: '08:00', to: '09:00' })).toMatch('5 minutes')
    expect(wrong({ kind: 'minutes', every: 10, from: '10:00', to: '09:00' })).toMatch('before its beginning')
    expect(wrong({ kind: 'weeks', every: 1, start: '2026-12-26', weekdays: [], times: ['08:00'] })).toMatch('day of the week')
    expect(wrong({ kind: 'weeks', every: 1, start: '2026-12-26', weekdays: [8], times: ['08:00'] })).toMatch('does not exist')
    expect(wrong({ kind: 'months', every: 1, start: '2026-12-26', days: [0], times: ['08:00'] })).toMatch('day of the month')
    expect(wrong({ kind: 'days', every: 1, start: '2026-12-26', times: [] })).toBe('Choose a time.')
    expect(wrong({ kind: 'days', every: 1, start: '2026-12-01', times: ['08:00'], until: '2026-12-20' })).toMatch('No time is left')
  })
  it('reads like a sentence', () => {
    const text = (w: When): string => whenText(w, NOW)
    expect(text({ kind: 'once', day: '2027-01-03', time: '08:00' })).toBe('Once, on Sunday 3 January 2027 at 08:00')
    expect(text({ kind: 'days', every: 1, start: '2026-12-26', times: ['18:00', '08:00'] })).toBe('Every day at 08:00 and 18:00')
    expect(text({ kind: 'weeks', every: 1, start: '2026-12-26', weekdays: [5, 1, 2, 3, 4], times: ['08:00'] })).toBe('Every weekday at 08:00')
    expect(text({ kind: 'weeks', every: 1, start: '2026-12-26', weekdays: [4, 1], times: ['08:00'] })).toBe('Every Monday and Thursday at 08:00')
    expect(text({ kind: 'weeks', every: 2, start: '2026-12-26', weekdays: [1], times: ['08:00'], until: '2026-12-31' })).toBe('Every 2 weeks on Monday at 08:00, until Thursday 31 December')
    expect(text({ kind: 'months', every: 1, start: '2026-12-26', days: [-1, 1, 22], times: ['09:00'] })).toBe('Every month on the 1st, the 22nd and the last day at 09:00')
    expect(text({ kind: 'minutes', every: 30, from: '08:00', to: '18:00', weekdays: [1, 2, 3, 4, 5] })).toBe('Every 30 minutes from 08:00 to 18:00, every weekday')
    expect(text({ kind: 'minutes', every: 60, from: '00:00', to: '23:59' })).toBe('Every hour')
    expect(momentText(at('2026-12-27 08:00'), NOW)).toBe('tomorrow at 08:00')
    expect(momentText(at('2026-12-26 18:05'), NOW)).toBe('today at 18:05')
    expect(dayText('2026-12-28', NOW)).toBe('Monday 28 December')
  })
})
