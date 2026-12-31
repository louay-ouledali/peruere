import { READY_SCHEDULES, readyFor } from '@app/shared'
import { describe, expect, it } from 'vitest'

describe('the ready ones', () => {
  it('have a title, a task and one thing that wakes them', () => {
    expect(new Set(READY_SCHEDULES.map((r) => r.id)).size).toBe(READY_SCHEDULES.length)
    for (const r of READY_SCHEDULES) { expect(r.title.length, r.id).toBeGreaterThan(0); expect(r.task.length, r.id).toBeGreaterThan(20); expect([!!r.when, !!r.begins].filter(Boolean), r.id).toHaveLength(1) }
    expect(READY_SCHEDULES.map((r) => r.title)).toEqual(expect.arrayContaining(['Before an appointment', 'Back at the desk', 'A page changes', 'A program ends', 'Evening', 'New files']))
  })
  it('say in one sentence what they do, are few, and name the service they need', () => {
    expect(READY_SCHEDULES.length).toBeLessThanOrEqual(17)
    for (const r of READY_SCHEDULES) {
      expect(r.does, r.id).toMatch(/^[^.!?]{3,80}\.$/)
      expect(r.needs, r.id).toBe(typeof r.begins === 'object' && r.begins.kind === 'service' ? r.begins.service : undefined)
    }
  })
  // A quiet one that never speaks would be of no use.
  it('tell a quiet one to speak with tell_user', () => { for (const r of READY_SCHEDULES) if (r.quietly) expect(r.task, r.id).toContain('tell_user') })
  it('wait for mail at the mail service that is connected', () => {
    const of = (id: string, on: string[]) => { const r = readyFor(READY_SCHEDULES.find((x) => x.id === id)!, on); return [r.needs, typeof r.begins === 'object' && r.begins.kind === 'service' ? r.begins.service : ''] }
    for (const id of ['mail', 'answers']) {
      expect(of(id, ['mail', 'outlook-mail'])).toEqual(['outlook-mail', 'outlook-mail']); expect(of(id, ['google-mail'])).toEqual(['google-mail', 'google-mail'])
      expect(of(id, ['mail'])).toEqual(['mail', 'mail']); expect(of(id, [])).toEqual(['mail', 'mail'])
    }
  })
})
