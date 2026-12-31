import { describe, expect, it } from 'vitest'
import { applied, cellsOf, linkedFile, moved, nextLine, numbersOf, remarked, signsOf, stepOf, withoutTags, type Held, type Put } from '../src/renderer/src/lib/write.ts'

/** `|` stands where the mark begins and ends. */
const held = (s: string): Held => { const from = s.indexOf('|'), to = s.lastIndexOf('|'); return { text: s.replaceAll('|', ''), from, to: to === from ? to : to - 1 } }
const after = (s: string, f: (h: Held) => Put): string => { const h = held(s), p = f(h), t = applied(h.text, p); return p.from === p.to ? `${t.slice(0, p.from)}|${t.slice(p.from)}` : `${t.slice(0, p.from)}|${t.slice(p.from, p.to)}|${t.slice(p.to)}` }
describe('writing in a file', () => {
  it('knows how far one step is', () => {
    expect(stepOf('a {\n  b {\n    c\n  }\n}')).toBe('  '); expect(stepOf('a:\n    b\n    c:\n        d')).toBe('    '); expect(stepOf('a {\n\tb\n}')).toBe('\t'); expect(stepOf('/**\n * a\n */\nb')).toBe('  ')
  })
  it('moves lines in and out', () => {
    expect(after('ab|', (h) => moved(h, '    ', false))).toBe('ab  |'); expect(after('|a\nb|\nc', (h) => moved(h, '  ', false))).toBe('  |a\n  b|\nc'); expect(after('  |a\n  b|\nc', (h) => moved(h, '  ', true))).toBe('|a\nb|\nc')
    expect(after('|a\n|b', (h) => moved(h, '  ', false))).toBe('  |a\n|b'); expect(after(' x|', (h) => moved(h, '  ', true))).toBe('x|')
  })
  it('begins a new line where the old one begins', () => {
    expect(after('  a|', (h) => nextLine(h, '  '))).toBe('  a\n  |'); expect(after('if (a) {|}', (h) => nextLine(h, '  '))).toBe('if (a) {\n  |\n}'); expect(after('def a():|', (h) => nextLine(h, '    '))).toBe('def a():\n    |'); expect(after('// so:|', (h) => nextLine(h, '  '))).toBe('// so:\n|')
  })
  it('makes remarks and lines out of them again', () => {
    expect(applied('  a\n    b', remarked({ text: '  a\n    b', from: 0, to: 9 }, ['//', '']))).toBe('  // a\n  //   b'); expect(applied('  // a\n  //   b', remarked({ text: '  // a\n  //   b', from: 0, to: 15 }, ['//', '']))).toBe('  a\n    b')
    expect(applied('a', remarked({ text: 'a', from: 0, to: 0 }, ['<!--', '-->']))).toBe('<!-- a -->'); expect(applied('<!-- a -->', remarked({ text: '<!-- a -->', from: 0, to: 0 }, ['<!--', '-->']))).toBe('a')
    expect([signsOf('a.py'), signsOf('a.ts'), signsOf('a.json'), signsOf('Dockerfile')]).toEqual([['#', ''], ['//', ''], null, ['#', '']])
  })
})
describe('files that are more than text', () => {
  it('reads a table', () => {
    expect(cellsOf('name;price\n"Tea; green";3,20\n"a ""b""";1\n\n')).toEqual([['name', 'price'], ['Tea; green', '3,20'], ['a "b"', '1']]); expect(cellsOf('a,b\n1,\n')).toEqual([['a', 'b'], ['1', '']]); expect(cellsOf('')).toEqual([])
    expect(['3,20', '1 200.5', '12 %', '€4', 'v1', '', '2026-12-29'].map(numbersOf([]))).toEqual([3.2, 1200.5, 12, 4, null, null, null]); const usual = ['950', '1,234', '1,234,567.5']; expect(usual.map(numbersOf(usual))).toEqual([950, 1234, 1234567.5]); const german = ['1.234,50', '3,20', '1,234']; expect(german.map(numbersOf(german))).toEqual([1234.5, 3.2, 1.234])
    // A file that begins with an empty line, and the hand right at its start.
    expect(moved({ text: '\na', from: 0, to: 0 }, '  ', false).words).toBe('  ')
  })
  it('leaves tags out, but not in code', () => { expect(withoutTags('<p align="center">Hello</p> `<b>` <!-- no -->\n```html\n<i>x</i>\n```\n1 < 2 and a<br>b')).toBe('Hello `<b>` \n```html\n<i>x</i>\n```\n1 < 2 and a  \nb') })
  it('knows where a link in a file leads', () => { expect(['b.md', './b.md#x', '../a%20b.ts', '/c.md', '../../x', 'https://a.b/c', '#here', 'mailto:a@b.c'].map((x) => linkedFile('docs/a.md', x))).toEqual(['docs/b.md', 'docs/b.md', 'a b.ts', 'c.md', null, null, null, null]) })
})
