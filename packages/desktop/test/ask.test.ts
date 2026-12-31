import { describe, expect, it } from 'vitest'
import { aboutCommand, block, endOf } from '../src/renderer/src/lib/ask.ts'

describe('a command that did not work, for the chat', () => {
  it('takes the end of what was printed, without the empty lines of a terminal', () => {
    expect(endOf('one  \ntwo\n\n\n\nthree\n\n\n')).toBe('one\ntwo\n\nthree'); expect(endOf(Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n')).split('\n')).toHaveLength(60)
    const long = endOf(Array.from({ length: 50 }, (_, i) => `${i} ${'x'.repeat(300)}`).join('\n')); expect(long.length).toBeLessThanOrEqual(6_000); expect(long).toMatch(/^\d+ x/); expect(long).toMatch(/49 x+$/)
  })
  it('is not ended by signs the program prints itself', () => { expect(block('a')).toBe('```\na\n```'); expect(block('see\n```js\nx\n```')).toMatch(/^````\n[^]*\n````$/) })
  it('names the command on one line and what is wanted', () => { expect(aboutCommand('npm run dev', 'ended with code 1', 'no such file')).toBe('`npm run dev` ended with code 1.\n\n```\nno such file\n```\n\nFind out why, and mend it.'); expect(aboutCommand('a\n  b', 'did not start', '')).toBe('`a; b` did not start.\n\nFind out why, and mend it.') })
})
