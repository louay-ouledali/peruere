import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { NewsItem } from '@app/shared'
import { News } from '../../src/news/news.ts'

describe('bots during an appointment', () => {
  it('are kept quiet, and what came is told once when it is over', () => {
    let now = new Date('2026-12-31T14:10:00'), ends: number | null = Date.parse('2026-12-31T15:00:00'), last: NewsItem[] = []
    const news = new News({
      db: new DatabaseSync(':memory:'), now: () => now, meeting: () => ends, onChange: (items) => { last = items }, onQuiet: () => {}, keep: { read: () => null, write: () => {} },
      session: () => null, botName: () => 'Sable', answer: () => '', schedule: () => null, events: async () => [],
    })
    news.add({ kind: 'bot', title: 'Sable', says: 'A mail came.', go: { to: 'chat' } })
    expect(news.holds('follow')).toBe(true)
    // Reminders and questions are no talk of a bot.
    expect(news.holds('reminder')).toBe(false); expect(news.holds('asks')).toBe(false)
    expect(last[0]).toMatchObject({ held: true })
    news.tick(); expect(news.list().map((x) => x.kind)).toEqual(['bot'])
    now = new Date('2026-12-31T15:01:00'); ends = null
    news.tick()
    expect(news.list().find((x) => x.kind === 'quiet')).toMatchObject({ title: 'Your appointment is over' })
    news.tick(); expect(news.list()).toHaveLength(2)
    news.close()
  })
})
