import { expect, it } from 'vitest'
import { namesIn } from '../../src/schedule/running.ts'

it('reads the names out of what the system prints', () => {
  expect(namesIn('"System Idle Process","0","Services","0","8 K"\r\n"blender.exe","42","Console","1","9 K"\r\n\r\n', true)).toEqual(['System Idle Process', 'blender.exe'])
  expect(namesIn('/usr/bin/blender\nbash\n', false)).toEqual(['blender', 'bash'])
})
