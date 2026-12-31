import { describe, expect, it, vi } from 'vitest'
import { shortOf } from '../../src/connect/answers.ts'
import { Connect } from '../../src/connect/connect.ts'
import type { Line } from '../../src/connect/line.ts'
import { SERVICES } from '../../src/connect/services.ts'

/** The short number of a mail outlives a new start, since it is kept beside the keys. */
function connect(start: unknown) {
  const taken: string[] = [], line: Line = { connect: async () => {}, close: async () => {}, call: async (_, input) => { taken.push(input['item']!); return {} } }
  let kept = start
  const c = new Connect({ read: () => kept, write: (k) => { kept = structuredClone(k) }, safe: async () => { throw new Error('not here') }, open: () => line })
  vi.spyOn(c, 'isOn').mockReturnValue(true)
  return { c, taken, kept: () => kept }
}
const outlook = SERVICES.find((s) => s.id === 'outlook-mail')!, LONG = `AAk+${'x'.repeat(140)}=`, signal = new AbortController().signal

describe('the short number of a mail', () => {
  it('is eight letters and digits, and another at another service', () => {
    expect(shortOf('outlook-mail', LONG)).toMatch(/^[0-9a-f]{8}$/); expect(shortOf('google-mail', LONG)).not.toBe(shortOf('outlook-mail', LONG))
  })
  it('stands for the mail again after a new start, and an unknown one stays as it is', async () => {
    const first = connect({})
    await first.c.call(outlook, 'prepare_reply', { item: LONG }, signal)
    expect(first.kept()).toEqual({ _mails: { mails: [['outlook-mail', LONG]] } })
    const later = connect(first.kept())
    for (const item of [shortOf('outlook-mail', LONG), LONG, '0badcafe']) await later.c.call(outlook, 'draft_reply', { item, text: 'Yes' }, signal)
    expect(later.taken).toEqual([LONG, LONG, '0badcafe'])
  })
})
