import { describe, expect, it } from 'vitest'
import { meaning, meets } from '../../src/follow/meets.ts'

const e = (title: string, at = '2026-12-31T14:00:00', allDay = false) => ({ title, at, from: 'Work', ...(allDay ? { allDay } : {}) })
const thing = (title: string, due: string | null = null) => ({ title, due })

describe('which meeting belongs to a thing', () => {
  it('takes one whose words all stand in the other title', () => {
    expect(meets(thing('Presentation'), e('Presentation for the board'))).toBe(true)
    expect(meets(thing('Talk about the spring offer'), e('Spring offer with Maria'))).toBe(true)
    expect(meets(thing('Présentation Müller'), e('PRESENTATION MULLER'))).toBe(true)
  })
  it('takes one shared word only on the day it is due', () => {
    expect(meets(thing('Offer for the bakery', '2026-12-31'), e('Bakery opening'))).toBe(true)
    expect(meets(thing('Offer for the bakery', '2026-12-30'), e('Bakery opening'))).toBe(false)
    expect(meets(thing('Offer for the bakery'), e('Bakery opening'))).toBe(false)
  })
  it('does not take words that say nothing, short ones or whole days', () => {
    expect(meets(thing('Thursday meeting', '2026-12-31'), e('Meeting on Thursday'))).toBe(false)
    expect(meets(thing('Call with Ann', '2026-12-31'), e('Call with Bob'))).toBe(false)
    expect(meets(thing('Prices'), e('Prices', '2026-12-31', true))).toBe(false)
    expect(meaning('Treffen über März, réunion à 14h')).toEqual([])
  })
})
