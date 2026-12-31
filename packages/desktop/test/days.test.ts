import { expect, it } from 'vitest'
import type { Session } from '@app/shared'
import { byDay, dayOf, groupsOf, inList } from '../src/renderer/src/lib/days.ts'

const now = new Date(2026, 2, 30, 0, 20), at = (...t: [number, number, number, number, number]): string => new Date(...t).toISOString()
it('counts days by the calendar, not by 24 hours', () => {
  expect(dayOf(at(2026, 2, 30, 0, 5), now)).toBe('Today')
  expect(dayOf(at(2026, 2, 29, 23, 55), now)).toBe('Yesterday')
  expect(dayOf(at(2026, 2, 29, 0, 1), now)).toBe('Yesterday')
  expect(dayOf(at(2026, 2, 28, 23, 59), now)).toBe('Earlier')
})
it('keeps the order and leaves out empty headings', () => {
  const all = [{ id: 'a', updatedAt: at(2026, 2, 30, 0, 10) }, { id: 'b', updatedAt: at(2026, 2, 12, 9, 0) }, { id: 'c', updatedAt: at(2026, 2, 11, 9, 0) }]
  expect(byDay(all, now).map((g) => [g.day, g.all.map((x) => x.id)])).toEqual([['Today', ['a']], ['Earlier', ['b', 'c']]])
  expect(byDay([], now)).toEqual([])
})
it('puts pinned chats first whatever their day is, and leaves out archived ones', () => {
  const all = [{ id: 'a' }, { id: 'b', archived: true }, { id: 'c', pinned: true, labels: ['x'] }, { id: 'd', labels: ['x'] }].map((s) => ({ updatedAt: at(2020, 2, 1, 9, 0), state: 'idle', ...s })) as unknown as Session[], ids = (g: { day: string; all: Session[] }[]): unknown => g.map((x) => [x.day, x.all.map((s) => s.id)])
  expect(ids(groupsOf(all, null))).toEqual([['Pinned', ['c']], ['Earlier', ['a', 'd']]]); expect(ids(groupsOf(all, null, 1))).toEqual([['Pinned', ['c']], ['Earlier', ['a']]]); expect(ids(groupsOf(all, null, 9, 'x'))).toEqual([['Pinned', ['c']], ['Earlier', ['d']]])
})
it('shows of a schedule only its newest run, and one that is open or still busy', () => {
  const s = (id: string, schedule?: string, state = 'idle'): Session => ({ id, state, ...(schedule ? { schedule: { id: schedule } } : {}) }) as unknown as Session
  const all = [s('new', 'x'), s('plain'), s('older', 'x'), s('open', 'x'), s('busy', 'x', 'answering'), s('other', 'y')]
  expect(inList(all, 'open').map((x) => x.id)).toEqual(['new', 'plain', 'open', 'busy', 'other'])
})
