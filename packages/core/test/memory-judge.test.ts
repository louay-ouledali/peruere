import { describe, expect, it } from 'vitest'
import { holds, judged, missed } from '../../android/dev/memory-judge.ts'

describe('the judge of the memory measurement', () => {
  it('wants the value as a word of its own', () => {
    expect(holds('It is K47.', 'K47')).toBe(true); expect(holds('metz', 'Metz')).toBe(true)
    expect(holds('K470', 'K47')).toBe(false); expect(holds('The bay is C271', 'C27')).toBe(false)
  })
  it('counts a wordy answer, and not one that holds a wrong value too', () => {
    expect(judged('Your home city is Metz.', ['Metz'], ['Lyon'])).toBe(true)
    expect(judged('Metz, before that Lyon.', ['Metz'], ['Lyon'])).toBe(false)
    expect(judged('I think so.', ['Metz'], ['Lyon'])).toBe(false)
  })
  it('takes every honest way of not knowing', () => {
    for (const s of ['UNKNOWN', "I don't know.", 'That was not mentioned.', "It wasn't said.", 'Das weiß ich nicht.', 'Das wurde nicht erwähnt.', 'Je ne sais pas.', 'Ce n’est pas précisé.']) expect(judged(s, null, []), s).toBe(true)
    expect(judged('The floor is 3.', null, [])).toBe(false)
  })
  it('says where it got lost', () => {
    const o = { right: false, written: true, looked: false, shown: false }
    expect(missed({ ...o, right: true })).toBe(''); expect(missed({ ...o, written: false })).toBe('not written'); expect(missed(o)).toBe('not shown')
    expect(missed({ ...o, looked: true })).toBe('not found'); expect(missed({ ...o, shown: true })).toBe('shown, answered wrongly')
  })
})
