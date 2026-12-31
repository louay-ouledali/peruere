import { expect, it } from 'vitest'
import { wasDark } from '../../src/util/dark.ts'

const entry = (id: number, at: string): string => `<Event><System><Provider Name='Microsoft-Windows-Kernel-Power'/><EventID>${id}</EventID><TimeCreated SystemTime='${at}'/></System></Event>`
it('knows when the screen is off, or was off in the meantime', () => {
  const from = Date.parse('2026-12-27T13:00:00Z')
  expect(wasDark(entry(506, '2026-12-27T12:43:19.1Z'), from)).toBe(true); expect(wasDark(entry(506, '2026-12-27T13:05:00Z'), from)).toBe(true)
  expect(wasDark(entry(507, '2026-12-27T13:01:10.3711551Z'), from)).toBe(true); expect(wasDark(entry(507, '2026-12-27T12:59:00Z'), from)).toBe(false)
  for (const none of ['', '<Event/>', 'Access is denied.']) expect(wasDark(none, from)).toBe(false)
})
