import { describe, expect, it } from 'vitest'
import { isFileName, languageOf, paint, titleOf } from '../src/renderer/src/lib/paint.ts'

/** Only the parts with a tone, such as "word const". */
const toned = (code: string, language: string): string[] => paint(code, language).flatMap(([k, t]) => (k ? [`${k} ${t}`] : []))

describe('the parts of code', () => {
  it('tells words, texts, numbers and remarks apart', () => {
    expect(toned('const total = 2 * (8 + 15) // sum', 'js')).toEqual(['word const', 'number 2', 'number 8', 'number 15', 'remark // sum'])
    expect(toned("fn a<'x>(b: &'x str) -> char { 'c' }", 'rust')).toEqual(['word fn', 'word str', 'word char', "text 'c'"])
    expect(toned('def f(x):\n    """doc"""\n    return x # yes', 'python')).toEqual(['word def', 'text """doc"""', 'word return', 'remark # yes'])
    expect(toned('{ "a": [1, true, "b"] }', 'json')).toEqual(['number 1', 'word true', 'text "b"']); expect(toned("SELECT a FROM t WHERE b = 'it''s' -- r", 'sql')).toEqual(['word SELECT', 'word FROM', 'word WHERE', "text 'it''s'", 'remark -- r'])
    expect(toned('<a href="x">it\'s</a>', 'html')).toEqual(['word <a', 'text "x"', 'word >', 'word </a>']); expect(toned('echo "$HOME" # r', 'sh')).toEqual(['word echo', 'text "$HOME"', 'remark # r']); expect(toned(' * the middle of a remark', 'ts')).toEqual(['remark * the middle of a remark'])
    expect(toned('@@ -1 +1 @@\n-old\n+new\n same', 'diff')).toEqual(['remark @@ -1 +1 @@\n', 'removed -old\n', 'added +new\n'])
  })
  it('never changes a letter, and is quick with what nobody closed', () => {
    for (const [c, l] of [['"'.repeat(5000), 'js'], ['/*'.repeat(5000), 'js'], ['`'.repeat(4999), 'js'], ['<'.repeat(9000), 'html'], [`${' '.repeat(20000)}*`, 'js'], ["'''".repeat(3000), 'py'], ['- '.repeat(9000), 'yaml'], ['naïve = "é😀" \\', 'py']] as const) { const at = performance.now(); expect(paint(c, l).map((x) => x[1]).join('')).toBe(c); expect(performance.now() - at).toBeLessThan(400) }
    expect(paint('const a', 'brainwave')).toEqual([[null, 'const a']]); expect(paint('x', 'constructor')).toEqual([[null, 'x']]); expect(paint('const a = 1\n'.repeat(9000), 'js')).toHaveLength(1)
  })
  it('knows the language of a file, and how it is written', () => { expect(languageOf('src/a.b/prices.test.ts')).toBe('ts'); expect(languageOf('C:\\x\\Dockerfile')).toBe('dockerfile'); expect(languageOf('LICENSE')).toBe(''); expect(titleOf('ts')).toBe('TypeScript'); expect(titleOf('elixir')).toBe('Elixir'); expect(titleOf('toString')).toBe('ToString') })
})

it('knows a word that can be the name of a file, and not an address or a call', () => {
  for (const name of ['a.ts', 'notes.md', 'x/y.py', '.env', 'photo.PNG']) expect(isFileName(name), name).toBe(true)
  for (const name of ['example.com', 'list.sort', 'https://x.org/a.js', 'www.x.sh', '@types/a.ts']) expect(isFileName(name), name).toBe(false)
})
