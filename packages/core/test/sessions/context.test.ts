import { expect, it } from 'vitest'
import type { AppEvent } from '@app/shared'
import { pieces } from '../../src/sessions/context.ts'

const said = (seq: number, at: string, text: string): AppEvent => ({ seq, sessionId: 's', at, type: 'message.user', messageId: `u${seq}`, text, from: 'window' }) as AppEvent
it('tells the day with the first message of each day, so the instructions stay the same', () => {
  const list = [said(1, '2026-12-25T10:00:00', 'one'), said(2, '2026-12-25T11:00:00', 'two'), said(3, '2026-12-26T09:00:00', 'three')]
  expect(pieces(list, 'x', new Map()).map((p) => p.turn.content)).toEqual(['(Today is Friday, 25 December 2026.)\none', 'two', '(Today is Saturday, 26 December 2026.)\nthree'])
  // What was sent before never changes, or the engine would have to read it all again.
  expect(pieces(list.slice(0, 2), 'x', new Map())).toEqual(pieces(list, 'x', new Map()).slice(0, 2))
})
