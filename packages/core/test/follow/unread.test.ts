/** Small models break off, leave out the frame or write something else. That must never look like "nothing was asked for". */
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { untilWords, type Bot } from '@app/shared'
import { Follows } from '../../src/follow/follow.ts'
import { pointsIn, pointsOf } from '../../src/follow/points.ts'
import { Rounds } from '../../src/work/until.ts'

const signal = new AbortController().signal
const TEXT = 'Please send the prices for spring.\nPlease add the delivery times too.'
const PRICES = { text: 'Prices', quote: 'send the prices for spring' }, TIMES = { text: 'Delivery times', quote: 'add the delivery times' }

describe('what a model wrote', () => {
  it('is read with and without its frame, and as far as it goes when it broke off', () => {
    expect(pointsIn(`Sure! ${JSON.stringify({ points: [PRICES] })}`)).toEqual({ points: [PRICES], whole: true })
    expect(pointsIn('{"points":[]}')).toEqual({ points: [], whole: true })
    expect(pointsIn(JSON.stringify([PRICES, TIMES]))).toEqual({ points: [PRICES, TIMES], whole: true })
    expect(pointsIn(JSON.stringify(PRICES))).toEqual({ points: [PRICES], whole: true })
    expect(pointsIn(`{"points":[${JSON.stringify(PRICES)},{"text":"Deliv`)).toEqual({ points: [PRICES], whole: false })
    for (const s of ['', 'Nothing.', '{}', '{"points":[{"text":"Del', '}{']) expect(pointsIn(s)).toBeNull()
  })
  it('is asked for once more in smaller pieces, and only what stays unread is told', async () => {
    let unread = 0
    const long = `${TEXT.split('\n')[0]}\n${'Nothing here. '.repeat(60)}\n${TEXT.split('\n')[1]}`, sizes: number[] = []
    const breaks = async (_: string, user: string): Promise<string> => {
      sizes.push(user.length)
      const all = [PRICES, TIMES].filter((p) => user.includes(p.quote))
      return all.length > 1 ? `{"points":[${JSON.stringify(all[0])},{"te` : JSON.stringify({ points: all })
    }
    expect(await pointsOf(long, breaks, signal, { unread: () => unread++ })).toEqual([PRICES, TIMES])
    expect(unread).toBe(0); expect(sizes.length).toBeLessThanOrEqual(4)
    let asked = 0
    expect(await pointsOf(TEXT, async () => { asked++; return 'I am happy to help!' }, signal, { unread: () => unread++ })).toEqual([])
    expect([asked, unread]).toEqual([2, 1])
  })
})

describe('what a bot follows', () => {
  const bot = { id: 'b1', name: 'Sable', on: true, quiet: null } as unknown as Bot
  let db: DatabaseSync, says: (system: string, user: string) => Promise<string>, reads: () => Promise<void>, follows: Follows
  const make = (): Follows => new Follows({
    db, onChange: () => {}, onNews: () => {}, bot: () => bot, mark: () => null, chat: async () => 'c', model: () => ({ away: false, ask: (system, user) => says(system, user) }),
    read: async (s, kept) => { if (s.kind === 'file') await reads(); const text = s.kind === 'file' ? 'The prices for spring are higher.' : kept ?? ''; return { text, places: [{ where: 'Line 1', text }] } },
  })
  beforeEach(() => { db = new DatabaseSync(':memory:'); reads = async () => {}; says = async () => 'Happy to help!'; follows = make() })

  it('reads a source again at the next look when the model gave no clear answer', async () => {
    const { id } = follows.add({ botId: 'b1', title: 'Offer' })
    follows.addSource(id, { kind: 'words', ref: 'a', title: 'Mail from Ana', role: 'asks', text: TEXT })
    follows.look(id); await follows.idle()
    expect(follows.get(id).points).toEqual([]); expect(follows.get(id).problem).toContain('no clear answer about “Mail from Ana”')
    says = async () => JSON.stringify({ points: [PRICES, TIMES] })
    follows.look(id); await follows.idle()
    expect(follows.get(id).points.map((p) => p.text)).toEqual(['Prices', 'Delivery times']); expect(follows.get(id).problem).toBeUndefined()
  })
  it('keeps what came out of an appointment before a model sorts it', async () => {
    const one = follows.add({ botId: 'b1', title: 'Offer' }).id, two = follows.add({ botId: 'b1', title: 'Garden' }).id
    let sort = (): void => {}
    const sorting = new Promise<void>((r) => { sort = r })
    says = async (system, user) => { if (!system.startsWith('You sort')) return '{"points":[]}'; await sorting; return /tree/.test(user.split('<sentence>')[1]!) ? '2' : '1' }
    const said = follows.heard(one, 'Send the prices. Cut the tree.')
    // The app is closed right here: everything is written down already.
    expect(Object.values(make().whole().find((f) => f.id === one)!.texts)).toEqual(['Send the prices. Cut the tree.'])
    sort(); await said
    const texts = (id: string): string[] => Object.values(follows.whole().find((f) => f.id === id)!.texts)
    expect([texts(one), texts(two)]).toEqual([['Send the prices.'], ['Cut the tree.']])
    expect([follows.get(one).next, follows.get(two).next]).toEqual(['Send the prices.', 'Cut the tree.'])
  })
  it('leaves nothing where all of it belongs to something else, and says when the thing is gone', async () => {
    const one = follows.add({ botId: 'b1', title: 'Offer' }).id, two = follows.add({ botId: 'b1', title: 'Garden' }).id
    follows.change({ id: one, next: 'Slide 3' })
    says = async (system) => (system.startsWith('You sort') ? '2' : '{"points":[]}')
    expect(await follows.heard(one, 'Cut the tree.')).toEqual({ says: 'Noted: nothing new for “Garden”.' })
    expect(follows.get(one)).toMatchObject({ sources: [], next: 'Slide 3' }); expect(follows.get(two).sources).toHaveLength(1)
    follows.remove(two)
    const three = follows.add({ botId: 'b1', title: 'Roof' }).id
    says = async (system) => { if (system.startsWith('You sort')) follows.remove(three); return '1' }
    expect(await follows.heard(three, 'Call them.')).toEqual({ says: '“Roof” is no longer there, so nothing was noted.' })
    expect(follows.list().map((f) => f.title)).toEqual(['Offer'])
  })
  it('does not bring back what the user removed while a bot was reading its files', async () => {
    const { id } = follows.add({ botId: 'b1', title: 'Offer' })
    follows.addPoint({ id, text: 'Prices' }); follows.addSource(id, { kind: 'file', ref: 'C:\\offer.md', title: 'offer.md', role: 'work' })
    reads = async () => { follows.remove(id) }
    await expect(follows.note(id, { point: '1', state: 'there', words: 'The prices for spring' }, signal)).rejects.toThrow('no longer there')
    expect(follows.list()).toEqual([]); expect(make().list()).toEqual([])
  })
})

it('a loop that could not read what was asked never says that everything is there', () => {
  const say = (points: { text: string; state: string }[], unread?: true): string => { const r = new Rounds({ check: '', asked: true, rounds: 3, minutes: 5 }); return untilWords(r.state(r.found(points, unread) ?? undefined)) }
  expect(say([], true)).toBe('The model gave no clear answer, so what you asked could not be checked. Look at it yourself.')
  expect(say([{ text: 'a', state: 'there' }], true)).toBe('Nothing is missing for certain, but not all you asked could be read. Look at it yourself.')
  expect(say([{ text: 'a', state: 'there' }])).toBe('Everything asked for is there.')
  expect(say([])).toBe('Nothing to check was found in what you asked.')
})
