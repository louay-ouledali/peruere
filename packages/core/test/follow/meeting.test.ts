import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Bot, DayEvent, Push } from '@app/shared'
import { Follows } from '../../src/follow/follow.ts'

const clock = (hm: string): Date => new Date(`2026-12-31T${hm}:00`)
const event = (title: string, from: string, to: string, where?: string): DayEvent => ({ title, at: clock(from).toISOString(), until: clock(to).toISOString(), from: 'Work', ...(where ? { where } : {}) })
const bot = { id: 'b1', name: 'Sable', on: true, quiet: null } as unknown as Bot

let db: DatabaseSync, follows: Follows, now: Date, events: DayEvent[], news: Push['follow.news'][], taken: boolean, away: boolean | null, quiet: Bot['quiet']
const make = (): Follows => new Follows({
  db, now: () => now, events: async () => events, taken: () => taken, onChange: () => {}, onNews: (n) => news.push(n), bot: () => ({ ...bot, quiet }),
  model: () => (away === null ? null : { away, ask: async (system) => JSON.stringify(system.startsWith('You find what') ? { points: [{ text: 'A sheet with the prices', quote: 'send a sheet with the prices' }] } : { there: 'no', words: '' }) }),
  read: async (_s, kept) => ({ text: kept ?? '', places: [] }), mark: () => null, chat: async () => 'c',
})
const at = async (hm: string): Promise<string[]> => { news = []; now = clock(hm); await follows.tick(); return news.map((n) => n.says) }
const thing = (title: string, ...points: string[]): string => {
  const f = follows.add({ botId: 'b1', title })
  for (const text of points) follows.addPoint({ id: f.id, text })
  return f.id
}
beforeEach(() => { db = new DatabaseSync(':memory:'); now = clock('09:00'); events = [event('Presentation', '14:00', '15:00', 'room 3')]; news = []; taken = false; away = false; quiet = null; follows = make() })

describe('around a meeting', () => {
  it('says once before it what is still open, also after a restart, and nothing about another', async () => {
    const id = thing('Presentation', 'Delivery times', 'Prices')
    thing('Thursday plans', 'Nothing')
    expect(await at('13:40')).toEqual([])
    expect(follows.get(id).coming).toMatchObject({ title: 'Presentation' })
    expect(await at('13:46')).toEqual(['“Presentation” begins at 14:00, room 3. Still open: “Delivery times” and “Prices”.'])
    expect(await at('13:48')).toEqual([])
    follows = make()
    expect(await at('13:50')).toEqual([])
    // Never while it runs.
    expect(await at('14:30')).toEqual([])
    expect(follows.get(id).coming).toBeUndefined()
  })
  it('says that everything is there, and leaves it to a job that begins with appointments', async () => {
    const id = thing('Presentation', 'Prices')
    follows.setPoint({ id, pointId: follows.get(id).points[0]!.id, state: 'done' })
    taken = true
    expect(await at('13:50')).toEqual([])
    expect(follows.about(events[0]!)).toBe('Presentation: everything that was asked for is there.')
    taken = false
    expect(await at('13:51')).toEqual(['“Presentation” begins at 14:00, room 3. Everything that was asked for is there.'])
  })
  it('asks once after it, not during another, not for what is finished or quiet, and later when the bot was quiet', async () => {
    const id = thing('Presentation'), done = thing('Presentation two')
    follows.change({ id: done, state: 'done' })
    events.push(event('Lunch', '15:00', '15:30'))
    expect(await at('15:03')).toEqual([])
    expect(await at('15:10')).toEqual([])
    quiet = { from: '15:00', to: '16:00' }
    expect(await at('15:40')).toEqual([])
    quiet = null
    expect(await at('16:05')).toEqual(['“Presentation” is over. What came out of it?'])
    expect(follows.get(id).asked).toMatchObject({ meeting: 'Presentation' })
    follows = make()
    expect(await at('16:10')).toEqual([])
  })
  it('gives it up after three hours, and counts two of the same name each', async () => {
    thing('Presentation')
    expect(await at('18:30')).toEqual([])
    events = [event('Presentation', '19:00', '19:15'), event('Presentation', '20:00', '20:15')]
    expect(await at('19:25')).toHaveLength(1)
    expect(await at('20:25')).toHaveLength(1)
  })
  it('keeps what came out of it, and takes new wishes from it with their sentence', async () => {
    const id = thing('Presentation')
    await at('15:10')
    expect(await follows.heard(id, 'It went well. Please send a sheet with the prices.')).toEqual({ says: 'Noted for “Presentation”: 1 new thing, open.' })
    const f = follows.get(id)
    expect(f.points).toMatchObject([{ text: 'A sheet with the prices', quote: 'send a sheet with the prices', state: 'open' }])
    expect(f.next).toBe('It went well.'); expect(f.asked).toBeUndefined()
    expect(f.sources.at(-1)).toMatchObject({ title: 'What came out of “Presentation”', role: 'asks' })
    expect(news).toHaveLength(1)
  })
  it('keeps the words without a model here, and reads them at the next look', async () => {
    const id = thing('Presentation')
    away = null
    expect(await follows.heard(id, 'Please send a sheet with the prices.')).toEqual({ says: 'Noted for “Presentation”.' })
    expect(follows.get(id).points).toEqual([])
    away = false; follows.look(id); await follows.idle()
    expect(follows.get(id).points).toHaveLength(1)
  })
  it('writes only about what is due once less was asked for, and takes that back', async () => {
    const id = thing('Presentation', 'Prices')
    follows.change({ id, less: true })
    events = [event('Presentation', '14:00', '15:00')]
    // A day that came close and the words around a meeting still come.
    expect(await at('13:50')).toHaveLength(1)
    expect(follows.get(id).less).toBe(true)
    follows.change({ id, less: false })
    expect(follows.get(id).less).toBeUndefined()
  })
  it('gives back the words of what was pasted, and nothing of a file', () => {
    const id = thing('Presentation')
    const f = follows.addSource(id, { kind: 'words', ref: 'x', title: 'Pasted words', role: 'asks', text: 'Please explain the prices.' })
    expect(follows.words(id, f.sources[0]!.id)).toEqual({ text: 'Please explain the prices.' })
    expect(follows.words(id, 'nothing')).toEqual({ text: '' })
  })
  it('says the news of a day once, after seven, when the user is there', async () => {
    let away = 900
    follows = new Follows({ db, now: () => now, away: () => away, job: () => false, events: async () => events, onChange: () => {}, onNews: (n) => news.push(n), bot: () => ({ ...bot, quiet }), model: () => null, read: async () => ({ text: '', places: [] }), mark: () => null, chat: async () => 'c' })
    events = []
    const later = thing('Offer', 'Prices'), soon = thing('Report', 'Numbers')
    follows.change({ id: later, due: '2027-01-01' })
    expect(await at('06:30')).toEqual([])
    expect(await at('08:00')).toEqual([])
    away = 10
    expect(await at('08:05')).toEqual(['Offer: due tomorrow. Still open: “Prices”.'])
    // What turns up later and is due today comes at once, what is due another day waits.
    follows.change({ id: soon, due: '2027-01-01' })
    expect(await at('11:00')).toEqual([])
    follows.change({ id: soon, due: '2026-12-31' })
    expect(await at('11:05')).toEqual(['Report: due today. Still open: “Numbers”.'])
  })
  it('leaves the morning to the job that says good morning, until noon', async () => {
    follows = new Follows({ db, now: () => now, job: () => true, events: async () => [], onChange: () => {}, onNews: (n) => news.push(n), bot: () => bot, model: () => null, read: async () => ({ text: '', places: [] }), mark: () => null, chat: async () => 'c' })
    const id = thing('Offer', 'Prices')
    follows.change({ id, due: '2026-12-31' })
    expect(await at('07:10')).toEqual([])
    expect(follows.morning()).toBe('Offer: due today. Still open: “Prices”.')
    expect(await at('12:30')).toEqual([])
    expect(follows.morning()).toBeNull()
  })
  it('sorts what came out of a meeting to the things it is about, and keeps the rest', async () => {
    const asked: string[] = []
    follows = new Follows({
      db, now: () => now, events: async () => events, onChange: () => {}, onNews: () => {}, bot: () => bot, mark: () => null, chat: async () => 'c', read: async (_s, kept) => ({ text: kept ?? '', places: [] }),
      model: () => ({ away: false, ask: async (system, user) => {
        if (system.startsWith('You sort')) { asked.push(user); return /Ben/.test(user.split('<sentence>')[1]!) ? '2' : /weather/.test(user) ? '0' : '1' }
        if (!system.startsWith('You find what')) return '{}'
        return JSON.stringify({ points: /sheet/.test(user) ? [{ text: 'A sheet', quote: 'send a sheet' }] : /call Ben/.test(user) ? [{ text: 'Call Ben', quote: 'call Ben' }] : [] })
      } }),
    })
    const one = thing('Presentation'), two = thing('Offer for Ben')
    expect(await follows.heard(one, 'Please send a sheet. Also call Ben about it. Nice weather.')).toEqual({ says: 'Noted: 1 for “Presentation”, 1 for “Offer for Ben”.' })
    expect(asked[0]).toContain('1. Presentation\n2. Offer for Ben')
    expect(follows.words(one, follows.get(one).sources.at(-1)!.id).text).toBe('Please send a sheet. Nice weather.')
    expect(follows.words(two, follows.get(two).sources.at(-1)!.id).text).toBe('Also call Ben about it.')
    // Twenty sources are the most: the oldest words make room, and their points stay.
    for (let i = 0; i < 25; i++) await follows.heard(one, `Fine ${i}.`)
    expect(follows.get(one).sources).toHaveLength(20); expect(follows.get(one).points.map((p) => p.text)).toContain('A sheet')
  })
})
