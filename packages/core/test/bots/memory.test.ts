import { describe, expect, it } from 'vitest'
import type { Followed } from '@app/shared'
import { following, MOST, once, recall, type Before } from '../../src/bots/recall.ts'
import { frame } from '../../src/memory/words.ts'
import { chats, follows, MATTER, memory, NOW, QUESTION, STALE } from './day60.ts'

const thing = (title: string, due: string | null, state: string): Followed => ({ title, due, state: 'on', next: '', points: [{ text: `point of ${title}`, state }] }) as unknown as Followed
const told = (window: number): string => {
  const m = memory(), to = { folder: null, reaches: false }
  m.tell('s', 'm1', { to, seen: new Set(), words: QUESTION, room: Math.min(6_000, Math.floor(window * 0.2)), anew: false })
  return recall(chats(), QUESTION) + following(follows(), NOW, QUESTION) + (m.words('s', 'm1', to) ?? '')
}

describe('what a bot knows on day 60', () => {
  for (const window of [8_192, 16_384, 32_768]) it(`holds what matters and nothing that is over, at ${window}`, () => {
    const all = told(window)
    expect(MATTER.filter((x) => !all.includes(x))).toEqual([])
    expect(STALE.filter((x) => all.includes(x))).toEqual([])
  })
})

describe('the rules', () => {
  it('a newer value replaces an older one that the app wrote, and a number that names something stays', () => {
    expect(frame('The price is 40 euros.')).toBe(frame('The price is 45 euros'))
    expect(frame('The weekly meeting is on Monday')).toBe(frame('The weekly meeting is on Thursday'))
    // Two appointments with the same person are two.
    for (const t of ['The meeting with Anna is on Monday at 10', 'The user sees the dentist on Thursday', 'The call with Ben is at 14']) expect([t, frame(t)]).toEqual([t, null])
    expect(frame('Invoice 105 is paid')).toBeNull(); expect(frame('My name is Robin')).toBeNull()
    const m = memory(), to = { folder: null, reaches: false }
    m.write({ text: 'The office closes at 5.', by: 'user' }); m.write({ text: 'The office closes at 6.', by: 'ai' })
    m.tell('s', 'm1', { to, seen: new Set(), words: 'office', room: 6_000, anew: false })
    // What the user wrote is never left out, and nothing is taken out of the memory.
    expect(m.words('s', 'm1', to)).toContain('closes at 5'); expect(m.list().map((f) => f.text)).toContain('The price of the desk lamp is 40 euros.')
  })
  it('a finished thing leaves after a while, and not before', () => {
    const now = new Date('2026-12-30T10:00:00Z')
    expect(following([thing('old', '2026-12-01', 'done')], now)).toBe('')
    expect(following([thing('fresh', '2026-12-28', 'done')], now)).toContain('fresh')
    expect(following([thing('late', '2026-12-01', 'open')], now)).toContain('late')
  })
  it('a job stands there once, with its newest run', () => {
    const run = (n: number): { session: { schedule?: string }; n: number } => ({ session: { schedule: 'morning' }, n })
    expect(once([run(2), run(1), { session: {}, n: 0 }], (x) => x.session as never).map((x) => x.n)).toEqual([2, 0])
  })
  it('what belongs to the question comes first, after the newest', () => {
    const lines = recall(chats(), 'What did the fair stand have?').split('\n').filter((l) => l.startsWith('- '))
    expect(lines[1]).toContain('Recipe'); expect(lines[3]).toContain('Stand at the fair')
    expect(following(follows(), NOW, 'the insurance').split('\n').find((l) => l.startsWith('- '))).toContain('Insurance renewal')
  })
  it('each part takes no more than its most', () => {
    const long: Before[] = Array.from({ length: 8 }, (_, n) => ({ ...chats()[0]!, session: { title: `t${n}`, updatedAt: '2026-12-01T10:00:00Z' }, messages: [{ role: 'user', text: 'word '.repeat(200) }, { role: 'assistant', state: 'done', text: 'word '.repeat(200) }] as never, left: Array.from({ length: 4 }, () => 'x'.repeat(80)) }))
    const got = recall(long).split('\n').filter((l) => l.startsWith('- '))
    expect(got.join('\n').length).toBeLessThanOrEqual(MOST.chats)
    expect(following(Array.from({ length: 6 }, (_, n) => ({ ...thing(`t${n}`, null, 'open'), next: 'n'.repeat(100), points: Array.from({ length: 4 }, () => ({ text: 'p'.repeat(70), state: 'open' })) }) as Followed)).split('\n').filter((l) => l.startsWith('- ')).join('\n').length).toBeLessThanOrEqual(MOST.followed)
  })
})
