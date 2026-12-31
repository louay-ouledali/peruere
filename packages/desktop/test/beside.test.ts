import { describe, expect, it } from 'vitest'
import { fitting, isNarrow, linkedPlan, opensBySelf } from '../src/renderer/src/lib/beside.ts'

it('a link in a plan leads only to Markdown of the folder', () => {
  expect([linkedPlan('plans/a.md', 'b.md'), linkedPlan('plans/a.md', '../README.md#top'), linkedPlan('a.md', './x%20y.md')]).toEqual(['plans/b.md', 'README.md', 'x y.md'])
  for (const no of ['../../x.md', 'https://x.org/a.md', 'file:///c:/a.md', '/a.md', '#a', 'a.txt', '%', undefined]) expect(linkedPlan('plans/a.md', no), String(no)).toBeNull()
})
describe('the side of the window', () => {
  it('leaves enough for the chat and for itself, whatever was wished for', () => {
    expect([fitting(620, 1_156), fitting(2_000, 1_156), fitting(10, 1_156)]).toEqual([620, 676, 360])
    for (const room of [840, 900, 1_156, 2_200]) for (const wish of [0, 500, 5_000]) { const w = fitting(wish, room); expect(w).toBeGreaterThanOrEqual(360); expect(room - w).toBeGreaterThanOrEqual(480) }
  })
  it('shows one of both in a narrow window, also when the list of chats takes the room', () => { expect([isNarrow(940, 940), isNarrow(1_099, 1_099), isNarrow(1_100, 816), isNarrow(1_100, 1_100), isNarrow(1_440, 1_156)]).toEqual([true, true, true, false, false]) })
  it('opens by itself only for the chat on the screen, and not after it was closed there', () => {
    const o = { was: 1, now: 2, works: 'a', open: 'a', closed: false }
    expect(opensBySelf(o)).toBe(true); for (const no of [{ now: 1 }, { works: null }, { open: 'b' }, { open: null }, { closed: true }]) expect(opensBySelf({ ...o, ...no }), JSON.stringify(no)).toBe(false)
  })
})
