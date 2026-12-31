import { describe, expect, it } from 'vitest'
import { Plain } from '../../src/terminal/plain.ts'

const see = (text: string, columns = 40, rows = 5): string => { const p = new Plain(columns, rows); p.write(text); return p.text() }
describe('what a person would see', () => {
  it('has no colours, titles or other codes', () => expect(see('\x1b[2J\x1b[m\x1b[H\x1b]0;title\x07\x1b[31mred\x1b[0m\x1b[K\r\n\x1b[?25hnext\x1b(B')).toBe('red\nnext'))
  it('shows moving lines in their last state', () => { expect(see('10%\r50%\r100%\r\ndone')).toBe('100%\ndone'); expect(see('a\r\nb\r\n\x1b[2A\x1b[2KA\x1b[2B\rc')).toBe('A\nb\nc'); expect(see('abc\b\bX')).toBe('aXc'); expect(see('one\x1b[1;1Hthe\x1b[2;3Hx')).toBe('the\n  x') })
  it('puts lines together that only the width had broken', () => { const long = 'x'.repeat(95); expect(see(`${long}\r\nend`)).toBe(`${long}\nend`) })
  it('keeps what has moved out of the window', () => expect(see(Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\r\n')).split('\n')).toHaveLength(50))
  it('reads a stream cut at any place the same way', () => {
    const text = '\x1b[31mrot \u{1F600} gr\u00fcn\x1b[0m\x1b]0;t\x1b\\\r\n\x1b[1;5Hab\x1b[K', whole = see(text)
    for (let i = 1; i < text.length; i++) { const p = new Plain(40, 5); p.write(text.slice(0, i)); p.write(text.slice(i)); expect(p.text(), String(i)).toBe(whole) }
  })
  it('counts wide letters as two places', () => { expect(see('\u4f60\u597d\x1b[1;5Hx')).toBe('\u4f60\u597dx'); expect(see('e\u0301x')).toBe('e\u0301x') })
  it('leaves out the middle of a flood', () => { const t = see(Array.from({ length: 20_000 }, (_, i) => `n${i}`).join('\r\n')); expect(t).toContain('lines left out]'); expect(t.startsWith('n0\n')).toBe(true); expect(t.endsWith('n19999')).toBe(true); expect(t.length).toBeLessThan(100_000) })
  it('is not brought down by nonsense', () => { for (const bad of ['\x1b[999999999A', '\x1b[9999;9999Hx', '\x1b[99999@', '\x1b[99999P', '\x1b[99999X', '\x1b[1J\x1b[1K', `\x1b]${'a'.repeat(30_000)}`]) expect(() => see(`a${bad}b`), JSON.stringify(bad.slice(0, 20))).not.toThrow() })
})
it('knows when a program waits behind its question', () => {
  const p = new Plain(40, 5)
  expect(p.asks()).toBeNull(); p.write('Go on? (y/n) '); expect(p.asks()).toBe('Go on? (y/n)'); p.write('y\r\n'); expect(p.asks()).toBeNull()
})
