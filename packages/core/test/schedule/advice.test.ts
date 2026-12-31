import { describe, expect, it } from 'vitest'
import { advise, type Candidate } from '../../src/schedule/advice.ts'
import { readDay, readTime, readWhen } from '../../src/schedule/tools.ts'

const c = (id: string, power: number, more: Partial<Candidate> = {}): Candidate => ({ id, name: id, strengths: ['chat', 'small-jobs', 'writing'], power, bytes: power * 0.6e9, tools: true, efforts: ['off', 'low', 'high'], ...more })
const tiny = c('tiny', 0.8), small = c('small', 4), large = c('large', 27, { strengths: ['code', 'tools', 'reasoning', 'chat'] })
const easy = { work: 'chat' as const, hard: false, tools: false }

describe('which model suits a task', () => {
  it('an easy task goes to the lightest one that is good enough, a hard one to the strongest', () => {
    const a = advise(easy, [tiny, small, large], null, [])
    expect(a.best).toMatchObject({ modelId: 'small', effort: 'low' }); expect(a.best!.why).toMatch('lightest'); expect(a.others.map((o) => o.modelId)).toEqual(['large', 'tiny'])
    expect(a.others[0]!.why).toBe('Stronger, and slower.'); expect(a.others[1]!.why).toMatch('too weak')
    expect(advise({ work: 'reasoning', hard: true, tools: false }, [tiny, small, large], null, []).best).toMatchObject({ modelId: 'large', effort: 'high' })
    expect(advise({ work: 'code', hard: false, tools: true }, [small, large], null, []).best!.modelId).toBe('large')
  })
  it('with one model it suggests that one, and says what lighter one is in the store', () => {
    const a = advise(easy, [large], null, [c('s1', 9), small, tiny])
    expect(a.best).toMatchObject({ modelId: 'large', why: 'The only model on this computer that can do this.' })
    expect(a.lighter).toMatchObject({ specId: 'small' }); expect(a.lighter!.why).toBe('2.2 GB instead of 15 GB, and good enough for this.')
    expect(advise({ ...easy, hard: true }, [large], null, [small]).lighter).toBe(null)
    expect(advise(easy, [small], null, [c('s2', 3.5)]).lighter).toBe(null)
  })
  it('without a model on this computer it is the one of the chat, and something to download', () => {
    const cloud = c('@x/big', 100, { strengths: null, bytes: 0 })
    const a = advise(easy, [], cloud, [small, c('s9', 9)])
    expect(a.best).toMatchObject({ modelId: '@x/big' }); expect(a.best!.why).toMatch('The model of this chat'); expect(a.lighter!.specId).toBe('small'); expect(advise({ ...easy, hard: true }, [], cloud, [small, c('s9', 9), c('s12', 12)]).lighter!.specId).toBe('s12')
    expect(advise(easy, [small], cloud, []).best!.modelId).toBe('small')
    expect(advise(easy, [], null, []).best).toBe(null)
  })
  it('never one that can\'t do it: without tools for a folder, or without an open effort', () => {
    expect(advise({ work: 'code', hard: false, tools: true }, [c('mute', 27, { tools: false }), small], null, []).best).toMatchObject({ modelId: 'small', why: expect.stringMatching('too weak') })
    expect(advise(easy, [c('big', 400, { efforts: [] }), small], null, []).best!.modelId).toBe('small')
  })
})

describe('times as a model writes them', () => {
  const now = new Date(2026, 11, 26, 10, 30)
  it('in many forms', () => {
    expect(['08:00', '8:00', '8', '8am', '8:30 PM', '12am', '12 pm', '20h15', '07:05:00'].map(readTime)).toEqual(['08:00', '08:00', '08:00', '08:00', '20:30', '00:00', '12:00', '20:15', '07:05'])
    for (const t of ['25:00', '8:75', '13pm', 'soon', '']) expect(() => readTime(t), t).toThrow('is not a time')
    expect([readDay('today', now), readDay('Tomorrow', now), readDay('monday', now), readDay('2027-01-05', now), readDay('Saturday', now, '18:00'), readDay('Sat', now, '08:00')]).toEqual(['2026-12-26', '2026-12-27', '2026-12-28', '2027-01-05', '2026-12-26', '2027-01-02'])
  })
  it('become times of a schedule', () => {
    const w = (i: object): unknown => readWhen({ title: 'x', task: 'x', ...i } as never, now), start = '2026-12-26'
    expect(w({ repeat: 'once', times: ['8:00'] })).toEqual({ kind: 'once', day: '2026-12-27', time: '08:00' })
    expect(w({ repeat: 'once', times: ['18:00'] })).toEqual({ kind: 'once', day: '2026-12-26', time: '18:00' })
    expect(w({ repeat: 'once', in_minutes: 20 })).toEqual({ kind: 'once', day: '2026-12-26', time: '10:50' })
    expect(w({ repeat: 'weeks', times: ['08:00'], weekdays: ['weekdays'] })).toEqual({ kind: 'weeks', every: 1, start, times: ['08:00'], weekdays: [1, 2, 3, 4, 5] })
    expect(w({ repeat: 'days', times: ['08:00'], weekdays: ['Monday', 'thu'] })).toEqual({ kind: 'weeks', every: 1, start, times: ['08:00'], weekdays: [1, 4] })
    expect(w({ repeat: 'minutes', every: 30, times: ['8', '18'], weekdays: ['weekend'] })).toEqual({ kind: 'minutes', every: 30, from: '08:00', to: '18:00', weekdays: [6, 7] })
    expect(w({ repeat: 'months', times: ['09:00'], days_of_month: [-1], until: '2027-06-30' })).toEqual({ kind: 'months', every: 1, start, times: ['09:00'], days: [-1], until: '2027-06-30' })
    expect(() => w({ repeat: 'days' })).toThrow('Say at which time')
  })
})
