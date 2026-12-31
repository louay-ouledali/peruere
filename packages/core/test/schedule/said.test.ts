import { describe, expect, it } from 'vitest'
import { firstSaid } from '../../src/schedule/tally.ts'

describe('the first thing an answer says', () => {
  it.each([
    ['# News\n\nTwo things happened today. The rest is quiet.', 'Two things happened today.'],
    ['Good morning. It rains until noon, then it gets dry.', 'Good morning. It rains until noon, then it gets dry.'],
    ['```js\nconst a = 1.\n```\n1. See [the page](https://a.example/x) for `more`', 'See the page for more'],
    ['| a | b |\n|---|---|\n| 1 | 2 |\n\nThe table has snake_case_names in it.', 'The table has snake_case_names in it.'],
    ['Version 2.5 of the program is out since this morning! Get it.', 'Version 2.5 of the program is out since this morning!'],
    ['> *Quoted* words come first here', 'Quoted words come first here'],
  ])('%j', (text, said) => { expect(firstSaid(text)).toBe(said) })
  it('has nothing to say without words, and cuts between words', () => {
    expect(firstSaid('')).toBeUndefined(); expect(firstSaid('---\n\n```\nonly code')).toBeUndefined()
    const long = firstSaid('word '.repeat(80))!
    expect(long.length).toBeLessThanOrEqual(140); expect(long.endsWith('word…')).toBe(true)
  })
})
