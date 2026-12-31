import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Bot, Schedule, Session } from '@app/shared'

let news: typeof import('../src/renderer/src/lib/news.ts')
beforeAll(async () => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }); news = await import('../src/renderer/src/lib/news.ts') })
const at = (h: number): string => `2026-12-29T${String(h).padStart(2, '0')}:00:00.000Z`, seen = { from: at(8), at: { c: at(12) } }
const bot = (id: string, on = true): Bot => ({ id, on, name: id }) as Bot
const job = (botId: string, runs: object[], more: object = {}): Schedule => ({ id: `job-${botId}`, title: botId, on: true, runs, botId, ...more }) as unknown as Schedule
const chat = (id: string, botId: string | undefined, h: number, more: object = {}): Session => ({ id, botId, updatedAt: at(h), state: 'idle', ...more }) as unknown as Session

describe('the bots above the chats', () => {
  it('puts first who needs the user, then who wrote, then who works, then the one with the newest chat', () => {
    const bots = ['first', 'late', 'c', 'wrote', 'works', 'asks', 'broken'].map((x) => bot(x)), jobs = [job('wrote', [{ at: at(9), state: 'done', sessionId: 's0' }]), job('c', [{ at: at(11), state: 'done', sessionId: 's1' }]), job('broken', [], { problem: 'x' })]
    const chats = [chat('s0', 'wrote', 9), chat('s1', 'c', 11), chat('s2', 'works', 13, { state: 'answering' }), chat('s3', 'asks', 10, { state: 'needs-you' }), chat('s4', 'late', 14)]
    expect(news.crewOf(bots, jobs, chats, seen).map((m) => [m.bot.id, m.note, m.news])).toEqual([['asks', 'Needs you', 's3'], ['broken', 'Needs you', undefined], ['wrote', 'Wrote to you', 's0'], ['works', 'At work', 's2'], ['late', undefined, undefined], ['c', undefined, undefined]])
  })
  it('lets a quiet job speak only when it told something, and leaves out who is off', () => {
    const run = { at: at(9), state: 'done', sessionId: 's' }, one = (r: object): unknown => news.crewOf([bot('q'), bot('x', false)], [job('q', [r], { quietly: true })], [], seen).map((m) => m.note)
    expect(one(run)).toEqual([undefined]); expect(one({ ...run, told: ['Look.'] })).toEqual(['Wrote to you'])
  })
  it('knows whose chat it is, also when only the job says so', () => {
    const bots = [bot('first'), bot('a'), bot('gone', false)], jobs = [job('a', [])]
    expect(news.mateOf(chat('1', 'a', 9), bots, jobs)).toBe('a'); expect(news.mateOf(chat('2', undefined, 9, { schedule: { id: 'job-a', title: 'a' } }), bots, jobs)).toBe('a')
    expect(news.mateOf(chat('3', undefined, 9), bots, jobs)).toBeNull(); expect(news.mateOf(chat('4', 'gone', 9), bots, jobs)).toBeNull(); expect(news.mateOf(chat('5', 'first', 9), bots, jobs)).toBeNull()
  })
})

describe('what a bot wrote', () => {
  it('is what its job told the user, not the report of the run', () => {
    const call = (tool: string, state: string, says?: string): unknown => ({ id: tool, tool, state, input: says ? { says } : {} })
    const m = (calls: unknown[]): never => ({ steps: [{ calls }] }) as never
    expect(news.toldIn(m([call('mail', 'done'), call('tell_user', 'done', 'Maria asks by Thursday. Shall I follow this?')]))).toBe('Maria asks by Thursday. Shall I follow this?')
    expect(news.toldIn(m([call('tell_user', 'failed', 'not said')]))).toBe('')
    expect(news.toldIn({})).toBe('')
  })
})
