import { expect, it } from 'vitest'
import { wallDrawing } from '../src/renderer/src/lib/walls.ts'

it('gives each element its own names in one drawing that is made once', () => {
  const one = wallDrawing('aurora', 'small', 'a1'), two = wallDrawing('aurora', 'small', 'b2')
  expect(one).toContain('a1'); expect(two).toBe(one.replaceAll('a1', 'b2'))
  expect(one).not.toContain('__name__')
})
