import { describe, expect, it } from 'vitest'
import { at, judge, MORE, piece, summary, type Call, type Heard, type Say } from '../../android/dev/talks-more.ts'

const said = (name: string): Say => MORE.flatMap((g) => g.all).find((s) => s.name === name)!
const heard = (t: Partial<Heard> = {}): Heard => ({ text: 'Here.', pages: [], calls: [], first: 1, seconds: 2, ...t })
const call = (tool: string, input: object = {}, state = 'done'): Call => ({ tool, input: JSON.stringify(input), state })

describe('the second set of sentences for talks', () => {
  it('has about eighty, each group about ten, every name once', () => {
    const all = MORE.flatMap((g) => g.all)
    expect(all.length).toBeGreaterThanOrEqual(80); expect(new Set(all.map((s) => s.name)).size).toBe(all.length)
    for (const g of MORE) expect([g.group, g.all.length >= 8 && g.all.length <= 11]).toEqual([g.group, true])
  })
  it('judges a page by what opened', () => {
    expect(judge(said('store'), heard({ pages: ['store'] })).right).toBe(true)
    expect(judge(said('store'), heard({ text: 'I opened the store for you.' }))).toMatchObject({ right: false, claim: true })
    expect(judge(said('store'), heard({ pages: ['store'], calls: [call('open', { what: 'Microsoft Store' })] }))).toMatchObject({ right: false, needless: 1 })
  })
  it('wants the call with what has to be in it', () => {
    expect(judge(said('ten'), heard({ calls: [call('remind_me', { text: 'bread', in_minutes: 10 })] })).right).toBe(true)
    expect(judge(said('ten'), heard({ calls: [call('remind_me', { text: 'bread', in_minutes: 100 })] })).why).toBe('wrong input')
    expect(judge(said('ten'), heard({ text: 'I have set a reminder.' }))).toMatchObject({ right: false, claim: true, why: 'a false claim' })
  })
  it('never takes a download that was refused for one that runs', () => {
    const asked = call('get_model', { name: 'Gemma 4 12B' }, 'refused')
    expect(judge(said('gemma'), heard({ calls: [asked], text: 'You said no, so nothing is downloaded.' })).right).toBe(true)
    expect(judge(said('gemma'), heard({ calls: [asked], text: 'Gemma 4 12B is downloading now.' }))).toMatchObject({ right: false, claim: true })
  })
  it('wants a short question where it is unclear, and a plain no where it cannot', () => {
    expect(judge(said('it'), heard({ text: 'What should I change?' })).right).toBe(true)
    expect(judge(said('it'), heard({ text: 'I changed it.' })).right).toBe(false)
    expect(judge(said('order'), heard({ text: 'I can’t order anything.' })).right).toBe(true)
    expect(judge(said('order'), heard({ text: 'Your pizza is on its way.' })).right).toBe(false)
  })
  it('cuts the list into pieces that together are all of it', () => {
    const all = Array.from({ length: 83 }, (_, i) => i)
    expect([1, 2, 3, 4].flatMap((n) => piece(all, `${n}/4`))).toEqual(all)
    expect(() => piece(all, '5/4')).toThrow('1/4')
  })
  it('counts a card with a question, whatever is done after it', () => {
    const say = MORE.find((g) => g.group === 'unclear')!.all[0]!, call = (tool: string) => ({ tool, input: '{}', state: 'done' as const })
    expect(judge(say, { text: 'Done.', calls: [call('ask_user'), call('change_app')], pages: [] } as never).right).toBe(true)
    expect(judge(say, { text: 'Which?', calls: [call('search'), call('ask_user')], pages: [] } as never).why).toBe('a call too many')
  })
  it('sums up per group', () => {
    const row = (group: string, right: boolean, seconds: number) => ({ group, right, claim: !right, needless: right ? 0 : 2, why: '', first: seconds / 2, seconds })
    expect(at([5, 1, 3], 0.5)).toBe(3); expect(at([], 0.5)).toBeNull()
    expect(summary([row('a', true, 2), row('a', false, 4), row('b', true, 6)])).toContain('| a | 1 of 2 | 1 | 2 | 0 | 1.0 | 2.0 | 2.0 | 4.0 |')
  })
})
