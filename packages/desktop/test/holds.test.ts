import { expect, it } from 'vitest'
import { held } from '../src/renderer/src/lib/holds.ts'

it('says what a program holds without quotes and brackets', () => {
  expect(held('monday: 1\nnote: "Longer runs on the weekend"\npacked: ["socks","a shirt"]')).toEqual([
    { name: 'monday', value: '1' }, { name: 'note', value: 'Longer runs on the weekend' }, { name: 'packed', value: 'socks, a shirt' },
  ])
})
it('puts a list of things on lines of their own', () => {
  expect(held('trip: [{"thing":"socks","packed":true},{"thing":"tent","packed":false}]')[0]!.value).toBe('thing socks, packed\nthing tent')
})
it('leaves words alone that are no JSON, also over several lines', () => {
  expect(held('letter: Dear Ben,\nsee you soon\nrate: 19 %')).toEqual([{ name: 'letter', value: 'Dear Ben,\nsee you soon' }, { name: 'rate', value: '19 %' }])
  expect(held('')).toEqual([])
})
