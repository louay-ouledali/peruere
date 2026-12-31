import { describe, expect, it } from 'vitest'
import { replace, replaceAll } from '../../src/agent/files.ts'
import { fitted } from '../../src/agent/fit.ts'

const put = (text: string, old: string, fresh: string, name = 'a.ts'): string | null => fitted(text, old, fresh, name)?.text ?? null

describe('a change whose spaces are wrong', () => {
  it('goes to the one place that fits, with the indentation of the file', () => {
    expect(put('class A {\n    go() {\n        return 1\n    }\n}\n', 'go() {\n    return 1\n}', 'go() {\n    const x = 2\n    return x\n}')).toBe('class A {\n    go() {\n        const x = 2\n        return x\n    }\n}\n')
    expect(put('if (x) {\n\treturn 1\n}', 'if (x) {\n  return 1\n}', 'if (x) {\n  if (y) {\n    return 2\n  }\n}')).toBe('if (x) {\n\tif (y) {\n\t\treturn 2\n\t}\n}')
    expect(put('a {\n  b\n}\n', '    a {\n      b\n    }', '    a {\n      c\n    }')).toBe('a {\n  c\n}\n')
  })
  it('keeps the line ends of the file, and lines that stay as they are', () => {
    expect(put('one  =  1\r\ntwo\r\nthree\r\n', 'one = 1\ntwo', 'one = 1\nTWO')).toBe('one  =  1\r\nTWO\r\nthree\r\n')
    // One line further in and one not: nobody can say how the rest should move.
    expect(put('one  =  1\r\n  two\r\n', 'one = 1\ntwo', 'one = 1\nTWO')).toBeNull()
    expect(put('x\r\n  y   \r\n', 'x\n  y', 'x\n  y\n  z')).toBe('x\r\n  y   \r\n  z\r\n')
  })
  it('changes nothing when two places fit, when words differ, or when it is about the spaces', () => {
    expect(put('\ta\n\tb\n\ta\n\tb\n', '  a\n  b', '  c')).toBeNull(); expect(put('\ta\n\tb\n', '  a\n  c', '  d')).toBeNull(); expect(put('a\n    b\n', 'a\n  b', 'a\n      b')).toBeNull()
  })
  it('takes lines away', () => { expect(put('a\n\tb\n\tc\nd\n', '  b\n  c\n', '')).toBe('a\nd\n') })
  it('moves every line by the same where spaces mean something', () => {
    expect(put('class A:\n    def f(self):\n        return 1\n', 'def f(self):\n    return 1', 'def f(self):\n    if x:\n        return 2\n    return 1', 'a.py')).toBe('class A:\n    def f(self):\n        if x:\n            return 2\n        return 1\n')
    expect(put('def f():\n    if x:\n        return 1\n', 'def f():\n  if x:\n    return 1', 'def f():\n  if x:\n    return 2', 'a.py')).toBeNull()
    expect(put('a:\n    - b: 1\n      c: 2\n', 'a:\n  - b: 1\n    c: 2', 'a:\n  - b: 3\n    c: 2', 'x.yml')).toBeNull()
    expect(put('all:\n\techo a\n\techo b\n', '    echo a\n    echo b', '    echo a\n    echo c', 'Makefile')).toBe('all:\n\techo a\n\techo c\n')
    expect(put('all:\n\techo a\n\techo b\n', '    echo a\n    echo b', '    echo a\n      echo c', 'Makefile')).toBeNull()
  })
  it('is used by the tool and says so, and an exact place always comes first', () => {
    expect(replace('if (x) {\n\treturn 1\n}', 'if (x) {\n  return 1\n}', 'y')).toMatchObject({ text: 'y', count: 1, fitted: true, line: 1 }); expect(replace('  a\n\ta', '  a', 'b')).toEqual({ text: 'b\n\ta', count: 1 })
  })
})
describe('several changes of one file', () => {
  it('are all made or none', () => {
    expect(replaceAll('a\nb\nc', [{ old_text: 'a', new_text: 'A' }, { old_text: 'c', new_text: 'C' }]).text).toBe('A\nb\nC')
    expect(() => replaceAll('a\nb', [{ old_text: 'a', new_text: 'A' }, { old_text: 'zz', new_text: 'C' }])).toThrow('Change 2 of 2 can\'t be made, so none of them was. old_text was not found')
  })
})
