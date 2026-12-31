import { describe, expect, it } from 'vitest'
import { faultWords, mendWords, readFaults } from '../src/renderer/src/lib/faults.ts'

describe('faults the model named', () => {
  it('reads the form it is asked for', () => {
    expect(readFaults('- `src/a.ts:12` The list is empty at the start.\n  It takes the first one without a look.\n\n  Show it: open a new chat.\n- `web/app.css:3` The colour is gone.')).toEqual([
      { file: 'src/a.ts', line: 12, name: 'The list is empty at the start', text: 'It takes the first one without a look.\n\nShow it: open a new chat.' }, { file: 'web/app.css', line: 3, name: 'The colour is gone', text: '' }])
  })
  it('reads other forms too', () => {
    const [a, b, c, d] = readFaults('Two things:\n\n1. **src/a.ts, line 12**: It breaks\n   Why it breaks.\n2. `lib\\b.py` (line 7) - Wrong sum\n\n### server.js:88\nThe port stays open.\nMore.\n\nsrc/d.go:4-9: Data is lost')
    expect([a, b, c, d]).toEqual([{ file: 'src/a.ts', line: 12, name: 'It breaks', text: 'Why it breaks.' }, { file: 'lib/b.py', line: 7, name: 'Wrong sum', text: '' }, { file: 'server.js', line: 88, name: 'The port stays open', text: 'More.' }, { file: 'src/d.go', line: 4, name: 'Data is lost', text: '' }])
  })
  it('shows the name and the reason apart, and stays readable for itself', () => {
    const said = '- `src/a.ts:12` The list is empty\n  It takes the first one.\n- `web/app.css:3` The colour is gone.\n\n```\n- `src/b.ts:1` Only code\n  here\n```'
    expect(faultWords(said)).toBe('- `src/a.ts:12` **The list is empty**  \n  It takes the first one.\n- `web/app.css:3` **The colour is gone.**\n\n```\n- `src/b.ts:1` Only code\n  here\n```')
    expect(readFaults(faultWords(said))).toEqual(readFaults(said)); expect(faultWords('- **`a.ts:1`** Bold already\n  Why')).toBe('- **`a.ts:1`** Bold already\n  Why'); expect(faultWords('I found nothing.')).toBe('I found nothing.')
  })
  it('finds none where none are named, not in code and not in what was left out', () => {
    expect(readFaults('Nothing found.')).toEqual([]); expect(readFaults('The change in a.ts looks right.')).toEqual([]); expect(readFaults('```\n- a.ts:1 x\n```')).toEqual([])
    expect(readFaults("- `a.ts:1` Bad\n\nNot read, because it didn't fit: big.ts")).toEqual([{ file: 'a.ts', line: 1, name: 'Bad', text: '' }])
  })
  it('knows names with other signs, and what only looks like one', () => {
    expect(readFaults('- `app/[id]/page.tsx:12` A\n- `src/my file.ts:3` B\n- `Dockerfile:3` C\n- src/+page.svelte:7 D\n- (shop)/größe.tsx:9: E').map((f) => [f.file, f.line, f.name])).toEqual([['app/[id]/page.tsx', 12, 'A'], ['src/my file.ts', 3, 'B'], ['Dockerfile', 3, 'C'], ['src/+page.svelte', 7, 'D'], ['(shop)/größe.tsx', 9, 'E']])
    expect(readFaults('- Node.js is old\n- e.g. this\n- `Array.from` copies it')).toEqual([])
    expect(readFaults('- `a.ts:1` Bad\n  - `b.ts:3` calls it\n- `c.ts:2` Worse')).toEqual([{ file: 'a.ts', line: 1, name: 'Bad', text: '- `b.ts:3` calls it' }, { file: 'c.ts', line: 2, name: 'Worse', text: '' }])
  })
  it('parts a long first line, and writes what is to be mended', () => {
    const [f] = readFaults(`- \`a.ts:1\` The number is read before it is there. ${'So the sum is wrong. '.repeat(6)}`); expect(f!.name).toBe('The number is read before it is there'); expect(f!.text).toMatch(/^So the sum/)
    expect(mendWords([{ file: 'a.ts', line: 1, name: 'Bad', text: 'Why.\n\nHow.' }])).toBe('Look at this fault. If it is real, mend it, and say how you checked it.\n\n- `a.ts:1` Bad\n  Why.\n\n  How.')
  })
})
