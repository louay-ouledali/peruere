import { describe, expect, it } from 'vitest'
import { pieces } from '../../src/sessions/context.ts'

describe('what was read of this computer in an earlier answer', () => {
  const at = new Date(2026, 11, 30, 15, 0).toISOString()
  const log = (part: string, tool = 'about_this_app') => [
    { type: 'message.user', messageId: 'q', text: 'How warm is it?', at },
    { type: 'answer.step', messageId: 'a', text: '', thinking: '', calls: [{ callId: 'c', tool, input: JSON.stringify({ part }) }] },
    { type: 'tool.done', callId: 'c', messageId: 'a', ok: true, output: '69 degrees' },
  ] as never[]
  const told = (part: string, current: string, tool?: string): string => JSON.stringify(pieces(log(part, tool), current, new Map() as never))
  it('stands while that answer is being made, and is called old after it', () => {
    expect(told('computer', 'a')).toContain('69 degrees')
    expect(told('computer', 'b')).toContain('(An older reading. Look again.)'); expect(told('computer', 'b')).not.toContain('69 degrees')
    expect(told('', 'a', 'computer_now')).toContain('69 degrees'); expect(told('', 'b', 'computer_now')).not.toContain('69 degrees')
  })
  it('stays where it does not change by the minute', () => { expect(told('app', 'b')).toContain('69 degrees') })
})
