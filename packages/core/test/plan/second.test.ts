import { describe, expect, it } from 'vitest'
import type { RunTask } from '@app/shared'
import { readFaults, secondOrder, unread } from '../../src/plan/second.ts'

describe('the second look', () => {
  it('takes one fault for each task and leaves out all other words', () => {
    expect([...readFaults('Here is what I found:\n\n**1**: `a.ts`: the empty list is not handled\n1: b.ts: another one for the first\n2: nothing found\n- Task 3: c.ts: returns the wrong sum\n9: d.ts: there is no such task\n4: ok', 4)]).toEqual([[0, '`a.ts`: the empty list is not handled'], [2, 'c.ts: returns the wrong sum']])
    for (const none of ['', 'nothing found', 'Nothing found.', '1: No faults found', 'Everything looks good to me, 10 of 10.']) expect(readFaults(none, 3).size, none).toBe(0)
  })
  it('shows each task beside its changes, and cuts long ones openly', () => {
    const change = (path: string, diff: string | null) => ({ path, kind: 'changed' as const, addedLines: 1, removedLines: 0, diff }), text = secondOrder('Sell tea', [{ task: { title: 'one', text: 'Do it.' }, changes: [change('a.ts', '+x'.repeat(5_000))] }, { task: { title: 'two', text: '' }, changes: [change('b.png', null)] }], 2_000)
    for (const has of ['Sell tea', '1. one', 'Do it.', 'cut off here', '2. two', 'b.png']) expect(text).toContain(has); expect(text.length).toBeLessThan(5_000)
  })
  it('reads only work of the light one that nobody has judged, at most twice', () => {
    const t = (more: Partial<RunTask>): RunTask => ({ key: 'a', title: 'a', state: 'done', tries: 1, by: 'light', messageId: 'm', ...more })
    expect(unread([t({})])).toHaveLength(1); expect(unread([t({ second: { times: 1, of: 'old' } })])).toHaveLength(1)
    for (const no of [{ by: 'strong' as const }, { state: 'failed' as const }, { settled: [] }, { second: { times: 1, of: 'm' } }, { second: { times: 2, of: 'old' } }]) expect(unread([t(no)]), JSON.stringify(no)).toEqual([])
  })
})
