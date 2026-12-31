import { describe, expect, it, vi } from 'vitest'
import { Connect } from '../../src/connect/connect.ts'
import type { Service } from '../../src/connect/services.ts'

/** Which of the two drafts a letter becomes, with the service itself played. */
function connect() {
  const c = new Connect({ read: () => ({}), write: () => {}, safe: async () => { throw new Error('not here') } }), called: [string, string, Record<string, string>][] = []
  vi.spyOn(c, 'isOn').mockReturnValue(true)
  vi.spyOn(c, 'call').mockImplementation(async (s: Service, action: string, input: Record<string, string>) => { called.push([s.id, action, input]); return action === 'writer_of' ? { items: [{ id: input['item']!, title: 'Dinner', by: 'ann@test.test' }] } : {} })
  return { c, called }
}
const letter = { to: 'ann@test.test', subject: 'Re: Dinner', text: 'Yes', answers: { service: 'outlook-mail', item: 'm1' } }

describe('the draft of a letter that answers a mail', () => {
  it('is an answer at the service of that mail', async () => {
    const { c, called } = connect(); await c.draft(letter)
    expect(called.map(([s, a]) => `${s} ${a}`)).toEqual(['outlook-mail writer_of', 'outlook-mail draft_reply']); expect(called[1]![2]).toEqual({ item: 'm1', text: 'Yes' })
  })
  it('is a plain draft once the address or the subject was changed', async () => {
    for (const changed of [{ to: 'bob@test.test' }, { to: 'ann@test.test, bob@test.test' }, { subject: 'Money' }]) {
      const { c, called } = connect(); await c.draft({ ...letter, ...changed })
      expect(called.at(-1)![1], JSON.stringify(changed)).toBe('write_draft')
    }
  })
})
