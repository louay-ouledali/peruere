import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { dayOf, type ScheduleInput } from '@app/shared'
import { Schedules } from '../../src/schedule/schedules.ts'

let db: DatabaseSync, schedules: Schedules, slow: number
const start = new Date(2026, 11, 30, 12, 0, 7)
const job = (more: Partial<ScheduleInput>): ScheduleInput => ({ title: 'Tea', task: 'Tea', when: { kind: 'once', day: dayOf(start), time: '12:01', second: 40 }, remind: true, kind: 'chat', folder: null, modelId: 'none', effort: 'off', permission: 'read-only', web: false, into: 'new', missed: 'run', ...more })
const rang = (id: string): number | null => { const run = schedules.get(id).runs[0]; return run ? Date.parse(run.at) : null }

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(start); slow = 0
  db = new DatabaseSync(':memory:')
  schedules = new Schedules({
    db, now: () => new Date(), onChange: () => {}, onNews: () => {}, busy: () => null, problem: () => null, look: () => ({ state: 'done' }),
    begin: async () => ({ sessionId: 's', messageId: 'm' }), check: async () => ({ ok: true, output: '' }),
    programs: () => new Promise((done) => setTimeout(() => done([]), slow)),
  })
  schedules.begin()
})
afterEach(() => { schedules.close(); db.close(); vi.useRealTimers() })

it('rings at its second, between two looks of the clock', async () => {
  const { id } = schedules.add(job({}))
  await vi.advanceTimersByTimeAsync(92_900)
  expect(rang(id)).toBeNull()
  await vi.advanceTimersByTimeAsync(200)
  expect(rang(id)! - new Date(2026, 11, 30, 12, 1, 40).getTime()).toBeLessThan(100)
  expect(rang(id)!).toBeGreaterThanOrEqual(new Date(2026, 11, 30, 12, 1, 40).getTime())
})

it('rings while another look still takes its time, and only once', async () => {
  schedules.add(job({ remind: null, title: 'Watch', modelId: 'm1', begins: { kind: 'program', name: 'blender.exe', does: 'ends' } }))
  // Programs are looked at once a minute. At 12:01:22 that begins, at 12:01:24 the tea is ready, and at 12:01:27 the look ends.
  const { id } = schedules.add(job({ when: { kind: 'once', day: dayOf(start), time: '12:01', second: 24 } }))
  await vi.advanceTimersByTimeAsync(70_000); slow = 5_000
  await vi.advanceTimersByTimeAsync(6_900)
  expect(rang(id)).toBeNull()
  await vi.advanceTimersByTimeAsync(200)
  expect(rang(id)! - new Date(2026, 11, 30, 12, 1, 24).getTime()).toBeLessThan(100)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(schedules.get(id).runs).toHaveLength(1)
})

it('sets no clock of its own for something far away', () => {
  const before = vi.getTimerCount()
  schedules.add(job({ when: { kind: 'once', day: dayOf(start), time: '18:00' } }))
  expect(vi.getTimerCount()).toBe(before)
})
