import { describe, expect, it } from 'vitest'
import { fenced } from '../src/renderer/src/lib/fenced.ts'

describe('code in what the user wrote', () => {
  it('stands apart, without its marks', () => {
    expect(fenced('src/a.ts, line 1: Why?\n```ts\nconst a = 1\n```\n\nAnd this?\n````\n```\nx\n````')).toEqual([{ text: 'src/a.ts, line 1: Why?' }, { text: 'const a = 1', code: true, of: 'ts' }, { text: 'And this?' }, { text: '```\nx', code: true }])
  })
  it('changes nothing else', () => {
    for (const t of ['Only words', 'two\n\n  lines ', 'a ``` b ``` c', '```\nnever closed']) expect(fenced(t)).toEqual([{ text: t }])
  })
})
