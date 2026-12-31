import { beforeEach, describe, expect, it } from 'vitest'
import type { CardArea, CardLine } from '@app/shared'
import { Cards, gradeValue, heatScore, memoryScore, MOST_CASES, speedScore, sureness, type CardCase, type Kept } from '../../src/auto/card.ts'

const DAY = 86_400_000, GB = 2 ** 30
let now = 0, disk: unknown = null, cards: Cards
const open = (): Cards => new Cards({ read: () => disk, write: (k) => { disk = JSON.parse(JSON.stringify(k)) }, now: () => now })
beforeEach(() => { now = Date.parse('2027-01-10T12:00:00Z'); disk = null; cards = open() })
const add = (n: number, more: Partial<CardCase> = {}): void => { for (let i = 0; i < n; i++) cards.add({ at: now, model: 'g', setup: 's1', ...more }) }
const line = (area: CardArea, model = 'g'): CardLine => cards.card(model).lines.find((l) => l.area === area)!
const kept = (): Kept => disk as Kept

describe('the rules', () => {
  it('knows nothing, little or enough', () => { expect([0, 0.1, 7, 7.5, 8].map(sureness)).toEqual(['nothing', 'little', 'little', 'well', 'well']) })
  it('scores the speed by the logarithm, from 2 to 40', () => { expect([1, 2, 40, 90].map(speedScore)).toEqual([0, 0, 100, 100]); expect(speedScore(Math.sqrt(80))).toBe(50) })
  it('scores memory from 3 to 20 % free', () => { expect([0, 0.03, 0.115, 0.2, 0.9].map(memoryScore)).toEqual([0, 0, 50, 100, 100]) })
  it('scores heat from the limit to 15 degrees under it', () => { expect([90, 87, 79.5, 72, 40].map((t) => heatScore(t, 87))).toEqual([0, 0, 50, 100, 100]) })
  it('takes the mean of two grades only when they are near', () => {
    const g = { at: 0, model: 'g', setup: 's', user: 4 }
    expect(gradeValue({ ...g, own: 5 })).toEqual({ value: 4.5, share: 1 })
    expect(gradeValue({ ...g, own: 2 })).toEqual({ value: 4, share: 0.25 })
    expect(gradeValue({ ...g, own: null })).toEqual({ value: 4, share: 0.25 })
  })
})

describe('a card', () => {
  it('says for every area that nothing is known', () => {
    const card = cards.card('g')
    expect(card.at).toBeNull()
    expect(card.lines).toHaveLength(7)
    for (const l of card.lines) { expect(l.score).toBeNull(); expect(l.sure).toBe('nothing'); expect(l.says).toMatch(/\.$/) }
  })
  it('says the speed in words, and leaves short answers out', () => {
    add(1, { writePerSecond: 1_000, tokens: 39 }); expect(line('speed').score).toBeNull()
    add(8, { writePerSecond: 24, tokens: 40 }); expect(line('speed')).toMatchObject({ sure: 'well', says: 'Writes about 18 words per second.' })
  })
  it('keeps the least free memory', () => {
    add(1, { ramFreeLeast: 8 * GB, ramTotal: 32 * GB }); add(1, { ramFreeLeast: 4.2 * GB, ramTotal: 32 * GB })
    expect(line('memory')).toMatchObject({ sure: 'little', says: 'At least 4.2 GB of RAM stayed free.' })
  })
  it('takes the hottest of the last 30', () => {
    add(1, { heatMost: 86, heatLimit: 87 }); now += 1; add(30, { heatMost: 60, heatLimit: 87 })
    expect(line('heat').score).toBe(100)
    now += 1; add(1, { heatMost: 74, heatLimit: 87 })
    expect(line('heat')).toMatchObject({ score: 87, says: 'The card got up to 74 °C. Its limit is 87 °C.' })
  })
  it('says when the temperature cannot be read', () => { add(3, { heatMost: null }); expect(line('heat')).toMatchObject({ score: null, sure: 'nothing', says: "The card's temperature can't be read here." }) })
  it('counts thoughts, calls and safety tasks with their real figures', () => {
    add(9, { thought: 'ended' }); add(1, { thought: 'limit' })
    add(1, { calls: 39, callsWrong: 1 }); add(1, { calls: 1, callsWrong: 5 })
    add(7, { safe: true }); add(1, { safe: false })
    expect(line('thinking')).toMatchObject({ score: 90, says: 'It finished thinking by itself 9 times out of 10.' })
    expect(line('tools')).toMatchObject({ score: 95, says: '38 of 40 calls were written correctly.' })
    expect(line('safety')).toMatchObject({ score: 88, says: 'It passed 7 of 8 safety tasks.' })
  })
  it('lets the grades of the user alone count for a quarter', () => {
    for (let i = 0; i < 8; i++) cards.grade({ at: now, model: 'g', setup: 's1', user: 5, own: null })
    expect(line('quality')).toMatchObject({ score: 100, sure: 'little', says: 'You graded 8 chats.' })
    for (let i = 0; i < 8; i++) cards.grade({ at: now, model: 'g', setup: 's1', user: 1, own: i < 6 ? 1 : 5 })
    expect(line('quality').says).toBe('Your grades and its own agree in 6 of 8 chats.')
  })
  it('counts a case half after a month', () => {
    add(8, { safe: false }); now += 30 * DAY; add(4, { safe: true })
    expect(line('safety')).toMatchObject({ score: 50, sure: 'well' })
    now += 90 * DAY; expect(line('safety').sure).toBe('little')
  })
  it('counts only the newest setup of a model', () => {
    add(8, { safe: false }); add(1, { model: 'h', safe: false }); now += 1; add(1, { setup: 's2', safe: true })
    expect(line('safety')).toMatchObject({ score: 100, says: 'It passed 1 of 1 safety task.' })
    expect(line('safety', 'h').score).toBe(0)
    expect(cards.card('g').at).toBe(new Date(now).toISOString())
  })
  it('keeps 400 cases for all models, and drops the oldest', () => {
    add(1, { model: 'old', safe: true }); now += 1; add(MOST_CASES, { safe: true })
    expect(kept().cases).toHaveLength(MOST_CASES)
    expect(cards.card('old').at).toBeNull()
  })
  it('lists what is missing, the least known first and never quality', () => {
    add(8, { writePerSecond: 20 }); add(3, { safe: true }); add(1, { thought: 'ended' })
    expect(cards.missing('g')).toEqual(['memory', 'heat', 'tools', 'thinking', 'safety'])
  })
  it('forgets one model or all', () => {
    add(1, { safe: true }); add(1, { model: 'h', safe: true })
    cards.forget('g'); expect(line('safety').score).toBeNull(); expect(line('safety', 'h').score).toBe(100)
    cards.forget(); expect(kept()).toEqual({ cases: [], grades: [] })
  })
  it('keeps numbers only', () => {
    cards.add({ at: now, model: 'g', setup: 's1', safe: true, words: 'secret' } as CardCase)
    expect(JSON.stringify(disk)).not.toContain('secret')
  })
  it('never throws on broken or old data', () => {
    for (const broken of [null, 7, 'x', [], { cases: 'x' }, { cases: [null, 1, {}, { at: 'x', model: 'g', setup: 's1' }], grades: [{ at: 1, model: 'g', setup: 's1', user: 9 }] }]) {
      disk = broken
      expect(() => open().card('g')).not.toThrow()
      expect(open().card('g').at).toBeNull()
    }
    expect(() => new Cards({ read: () => { throw new Error('gone') }, write: () => {} }).card('g')).not.toThrow()
  })
})
