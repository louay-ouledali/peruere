import { expect, it } from 'vitest'
import { appointments, calendarFile, firstDay, hourLater } from '../src/renderer/src/lib/ics.ts'

const rows = [{ id: '1', head: true, text: 'Day 1', done: false }, { id: '2', head: false, text: 'Pack, and go', done: true }, { id: '3', head: true, text: 'Day 2', done: false }, { id: '4', head: false, text: 'Swim', done: false }]
it('makes one appointment, or one day for each heading', () => {
  expect(appointments(rows, { title: 'Trip', day: '2026-12-31', days: true })).toEqual([{ title: 'Day 1', day: '2026-12-31', text: '[x] Pack, and go' }, { title: 'Day 2', day: '2027-01-01', text: '- Swim' }])
  expect(appointments(rows, { title: 'Trip', day: '2026-12-31', time: '09:00', days: false })).toEqual([{ title: 'Trip', day: '2026-12-31', time: '09:00', text: 'Day 1\n[x] Pack, and go\n\nDay 2\n- Swim' }])
})
it('writes a file every calendar can read', () => {
  const o = { now: new Date('2026-12-29T10:00:00Z'), id: () => 'x', from: 'Peruere' }, day = calendarFile([{ title: 'A; b, c', day: '2026-12-31', text: `one\ntwo ${'ü'.repeat(80)}` }], o), hour = calendarFile([{ title: 'T', day: '2026-12-31', time: '23:30', text: '' }], o)
  expect(day).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\nSUMMARY:A\\; b\\, c\r\nDESCRIPTION:one\\ntwo'); expect(day).toContain('DTSTAMP:20261229T100000Z')
  expect(day.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true); expect(day.replace(/\r\n /g, '')).toContain('ü'.repeat(80))
  expect(hour).toContain('DTSTART:20261231T233000\r\nDTEND:20261231T235900'); expect(hourLater('09:15')).toBe('10:15')
})
it('begins on the next day of that name', () => {
  const on = (text: string): string => firstDay([{ id: '1', head: true, text, done: false }], new Date(2026, 11, 29, 9))
  expect([on('Saturday'), on('Tuesday morning'), on('Monday'), on('Day 1')]).toEqual(['2027-01-02', '2026-12-29', '2027-01-04', '2026-12-29']); expect(firstDay(undefined, new Date(2026, 0, 5))).toBe('2026-01-05')
})
