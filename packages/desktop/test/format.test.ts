import { expect, it } from 'vitest'
import { hurriedWords, pageCount } from '../src/renderer/src/lib/format.ts'

it('counts pages roundly, the rounder the more there are', () => {
  expect(pageCount(2_600)).toBe(3)
  expect(pageCount(32_768)).toBe(40)
  expect(pageCount(200_000)).toBe(250)
})
it('says that a thought was ended only when it was', () => {
  expect(hurriedWords({})).toBe('')
  expect(hurriedWords({ hurried: true })).toContain('asked it for the answer')
})
