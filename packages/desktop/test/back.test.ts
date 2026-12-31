import { beforeEach, expect, it, vi } from 'vitest'
import type { Message, Session } from '@app/shared'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); vi.stubGlobal('window', { bridge: {} })
const { changedAfter, someOf } = await import('../src/renderer/src/lib/back.ts'), { useApp } = await import('../src/renderer/src/lib/store.ts')

const session = { id: 's' } as Session
const m = (id: string, role: 'user' | 'assistant', paths: string[] = [], undone = false): Message => ({ id, role, changes: paths.map((path) => ({ path })), ...(undone ? { undone: true } : {}) }) as unknown as Message
const all = [m('u1', 'user'), m('a1', 'assistant', ['a.txt']), m('u2', 'user'), m('a2', 'assistant', ['b.txt', 'a.txt']), m('u3', 'user'), m('a3', 'assistant', ['c.txt'], true)]
beforeEach(() => useApp.setState({ messages: { s: all } }))

it('names each file that answers after this place changed, once, without the undone', () => {
  expect(changedAfter(session, all[0]!)).toEqual(['a.txt', 'b.txt'])
  // For an answer only what follows it counts.
  expect(changedAfter(session, all[1]!)).toEqual(['b.txt', 'a.txt'])
  expect(changedAfter(session, all[3]!)).toEqual([])
  expect(changedAfter(session, m('gone', 'user'))).toEqual([])
})
it('names two files and counts the rest', () => {
  expect(someOf(['src/a.ts'])).toBe('a.ts')
  expect(someOf(['a', 'x/b'])).toBe('a and b')
  expect(someOf(['a', 'b', 'c', 'd'])).toBe('a, b and 2 more')
})
