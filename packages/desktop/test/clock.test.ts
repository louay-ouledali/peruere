import { describe, expect, it } from 'vitest'
import { moved, timeOf } from '../src/renderer/src/lib/clock.ts'

describe('a time that somebody types', () => {
  it('understands the usual ways to write it', () => {
    for (const [typed, is] of [['8', '08:00'], ['08', '08:00'], ['815', '08:15'], ['0815', '08:15'], ['8:15', '08:15'], ['8.15', '08:15'], ['20h', '20:00'], ['20h30', '20:30'], [' 7:05 ', '07:05'], ['23:59', '23:59'], ['0', '00:00'], ['8:', '08:00'], ['8:5', '08:05']]) expect(timeOf(typed!), typed).toBe(is)
  })
  it('takes nothing that is no time', () => { for (const typed of ['', 'x', '24', '24:00', '8:60', '860', '12345', '8:15:00', '-1', '8 pm']) expect(timeOf(typed), typed).toBeNull() })
  it('goes around midnight', () => { expect(moved('23:50', 15)).toBe('00:05'); expect(moved('00:05', -15)).toBe('23:50'); expect(moved('08:00', 15)).toBe('08:15') })
})
