import { describe, expect, it } from 'vitest'
import { addRemark, asMessage, dropRemark, lookedAt, moved, useRemarks } from '../src/renderer/src/lib/remarks.ts'
import { readDiff } from '../src/renderer/src/ui/Diff.tsx'

const lines = readDiff('@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+more\n three')
const all = (chat: string): ReturnType<typeof useRemarks.getState>['of'][string] => useRemarks.getState().of[chat] ?? []

describe('comments on changed lines', () => {
  it('are kept for their chat and sent as one message with their lines', () => {
    addRemark('a', 'src/a.ts', lines, 3, 2, ' Why twice? ')
    addRemark('a', 'src/a.ts', lines, 1, 1, 'Name this better.')
    addRemark('b', 'src/a.ts', lines, 1, 1, '   ')
    expect(all('b')).toEqual([])
    expect(asMessage(all('a'))).toBe('src/a.ts, lines 2 to 3: Why twice?\n```\nTWO\nmore\n```\n\nsrc/a.ts, line 1: Name this better.\n```\none\n```')
    dropRemark('a', all('a')[0]!.id)
    expect(all('a').map((r) => r.text)).toEqual(['Name this better.'])
  })
  it('move with their lines, and go when the lines were taken out', () => {
    addRemark('c', 'x', lines, 2, 2, 'This one')
    const [r] = all('c')
    expect(moved(r!, readDiff('@@ -1,2 +1,3 @@\n+zero\n one\n TWO'))).toMatchObject({ from: 3, to: 3 })
    expect(moved(r!, readDiff('@@ -20 +20 @@\n-far\n+away'))).toBe(r)
    lookedAt('c', 'x', readDiff('@@ -1,3 +1,2 @@\n one\n-TWO\n more'))
    expect(all('c')).toEqual([])
  })
})
