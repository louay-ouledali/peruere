import { expect, it } from 'vitest'
import { applyDelta, type Message } from '@app/shared'
import { keepPrompts, promptsOf } from '../src/renderer/src/lib/transcript.ts'

const message = (id: string, role: Message['role'], text: string): Message => ({ id, role, text, thinking: '', state: role === 'user' ? 'done' : 'streaming', at: '2026-12-31T00:00:00.000Z' })

it('keeps the prompts from the whole transcript while an answer streams', () => {
  const full = [message('u1', 'user', 'first'), message('a1', 'assistant', ''), message('u2', 'user', 'second'), message('a2', 'assistant', '')]
  const index = promptsOf(full)
  expect([...index]).toEqual([['a1', 'first'], ['a2', 'second']])
  const streamed = full.with(3, applyDelta(full[3]!, { text: 'some words' }))
  keepPrompts(full, streamed)
  expect(promptsOf(streamed)).toBe(index)
  const edited = streamed.with(2, message('u2', 'user', 'changed'))
  expect(promptsOf(edited).get('a2')).toBe('changed')
  expect(promptsOf(edited.slice(0, 2)).has('a2')).toBe(false)
})
