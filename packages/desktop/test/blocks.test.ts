import { createElement as h, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { describe, expect, it } from 'vitest'
import { blocks } from '../src/renderer/src/lib/blocks.ts'

const one = (text: string) => h(Markdown, { remarkPlugins: [remarkGfm] }, text)
// A line break next to a paragraph, a list or a table can't be seen in the page. One between words, or inside code, can.
const TAG = '</?(?:p|pre|ul|ol|li|h[1-6]|blockquote|hr|table|thead|tbody|tr|th|td|section|div)(?: [^>]*)?/?>'
const seen = (html: string): string => html.split(/(<pre>[\s\S]*?<\/pre>)/).map((p, i) => (i % 2 ? p : p.replace(new RegExp(`\\n+(?=${TAG}|$)`, 'g'), '').replace(new RegExp(`(^|${TAG})\\n+`, 'g'), '$1'))).join('')
const whole = (t: string): string => seen(renderToStaticMarkup(one(t)))
const split = (t: string): string => seen(renderToStaticMarkup(h(Fragment, null, ...blocks(t).map((b, i) => h(Fragment, { key: i }, one(b))))))

const TEXTS: Record<string, string> = {
  plain: 'First.\n\nSecond, with **bold**\nand a second line.\n\n\n\nThird.\n',
  heading: '# One\n\nText\n\n## Two\nMore\n\nTitle\n===\n\nEnd\n\n---\n\nAfter',
  lists: 'Steps:\n\n1. One\n\n2. Two\n\n   more of two\n\n3. Three\n\nAfter the list.\n\n- a\n- b\n\n  - c\n\n* other list\n\nEnd',
  code: 'Look:\n\n```ts\nconst a = 1\n\nconst b = 2\n\n# no heading\n```\n\nThen\n\n~~~\n```\n\nstill code\n\n~~~\n\nEnd',
  'code in a list': '1. Do this:\n\n   ```sh\n   npm test\n\n   npm run build\n   ```\n\n2. Then that\n\nEnd\n\nReally',
  'code in a list that never closes': '- a\n\n  ```\n  code\n\nOut of the list\n\n```\nreal code\n\nmore code\n```\n\nEnd',
  'longer fence': '````md\n```\n\ninside\n\n```\n\nstill\n````\n\nOut\n\nEnd',
  'open code': 'Look:\n\n```ts\nconst a = 1\n\nconst b = 2\n\nfoo',
  'no fence': 'A line with ```code``` in it\n\n```a `b` c```\n\nEnd\n\nReally',
  quote: '> one\n\n> two\n>\n> three\n\nEnd\n\n> - a\n>\n> - b\n\nLast',
  table: 'Before\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nAfter\n\n| c |\n|---|\n| 3 |\n\nEnd',
  'link target below': 'See [the page][p].\n\nMore\n\n[p]: https://example.com\n\nEnd',
  'link target in a quote': 'See [the page][p].\n\n> [p]: https://example.com\n\nEnd',
  footnote: 'Claim[^1].\n\nMore\n\n[^1]: Source\n\n    with a second part\n\nEnd',
  comment: 'Before\n\n<!-- hidden\n\nstill hidden -->\n\nAfter\n\nEnd',
  'comment, then a link target': 'See [p].\n\nA\n\n<!-- x -->\n\nB\n\n[p]: https://example.com',
  html: '<div>\n\ninside **bold**\n\n</div>\n\nEnd\n\n<script>\nlet a\n\nlet b\n</script>\n\nReally',
  indented: 'Text\n\n    code\n\n    more code\n\nText\n\n  slightly in\n\nEnd',
  tasks: '- [ ] open\n- [x] done\n\nEnd\n\n+ plus\n\nReally\n\n1) one\n\n2) two\n\nLast',
  windows: 'One\r\n\r\nTwo\r\n\r\n```\r\ncode\r\n\r\nmore\r\n```\r\n\r\nEnd',
}

describe('blocks', () => {
  for (const [name, text] of Object.entries(TEXTS)) it(`looks the same in parts, at every point while it grows: ${name}`, () => {
    for (let n = 0; n <= text.length; n++) { const t = text.slice(0, n); expect(blocks(t).join('')).toBe(t); expect(split(t)).toBe(whole(t)) }
  })
  it('looks the same for mixed texts', () => {
    let seed = 7; const pick = <T>(all: T[]): T => all[(seed = (seed * 48_271) % 2_147_483_647) % all.length]!
    const parts = Object.values(TEXTS).filter((t) => !t.includes('\r')).flatMap((t) => t.split('\n'))
    for (let i = 0; i < 2_000; i++) { const t = Array.from({ length: 3 + (i % 14) }, () => pick(parts)).join('\n'); expect(split(t), JSON.stringify(t)).toBe(whole(t)) }
  })
  it('keeps what is settled, so only the end is read again', () => {
    const a = blocks('One\n\nTwo\n\n```\nx\n```\n\nThr'), b = blocks('One\n\nTwo\n\n```\nx\n```\n\nThree and more')
    expect(a.length).toBe(4); expect(b.slice(0, 3)).toEqual(a.slice(0, 3))
  })
})
