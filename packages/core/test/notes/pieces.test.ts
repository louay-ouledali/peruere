import { describe, expect, it } from 'vitest'
import { orderFor, withAnswer } from '../../src/notes/help.ts'
import { applied, linesOf, moved, shown, spans } from '../../src/notes/pieces.ts'

describe('changes in lines', () => {
  const a = linesOf('one\ntwo\nthree\nfour\nfive')
  it('finds them, and puts them on', () => {
    for (const b of ['one\n2\nthree\nfour\nfive', 'zero\none\ntwo\nthree\nfour\nfive', 'one\nfive', '', 'one\ntwo\nthree\nfour\nfive\nsix', 'x\ny'].map(linesOf)) expect(applied(a, spans(a, b)!)).toEqual(b)
    expect(spans(a, a)).toEqual([])
    expect(spans(a, linesOf('one\n2\n3\nfour\nfive'))).toEqual([{ at: 1, was: ['two', 'three'], now: ['2', '3'] }])
  })
  it('moves a change to where its place is now', () => {
    const s = { at: 3, was: ['four'], now: ['4'] }
    expect(moved(s, [{ at: 0, was: [], now: ['zero', 'and'] }])!.at).toBe(5)
    expect(moved(s, [{ at: 0, was: ['one', 'two'], now: [] }])!.at).toBe(1)
    expect(moved(s, [{ at: 4, was: ['five'], now: [] }])!.at).toBe(3)
    expect(moved(s, [{ at: 3, was: ['four'], now: ['vier'] }])).toBeNull()
    // New words in the middle of what somebody else took out have no place any more.
    expect(moved({ at: 2, was: [], now: ['new'] }, [{ at: 1, was: ['two', 'three'], now: [] }])).toBeNull()
  })
  it('gives the same change twice two names, and says when its place is gone', () => {
    const all = shown([{ at: 0, was: ['a'], now: ['b'] }, { at: 4, was: ['a'], now: ['b'] }], [{ at: 4, was: ['a'], now: ['mine'] }])
    expect(new Set(all.map((p) => p.piece.id)).size).toBe(2); expect(all.map((p) => p.piece.clash)).toEqual([undefined, true]); expect(all.map((p) => p.piece.line)).toEqual([1, 5])
  })
})
describe('what is asked and what comes back', () => {
  it('shows what stands around a part, and asks only for the part', () => {
    const text = 'Before it.\n\nThe part.\n\nAfter it.', from = text.indexOf('The'), t = orderFor(text, 'Shorter', { from, to: from + 9 })
    expect(t[0]!.role).toBe('system'); expect(t[1]!.content).toContain('<text>\nThe part.\n</text>'); expect(t[1]!.content).toContain('Give back only this part'); expect(t[1]!.content).toContain('Before it.'); expect(t[1]!.content.endsWith('Shorter')).toBe(true)
    expect(orderFor('', 'A list', { from: 0, to: 0 })[1]!.content).toContain('still empty'); expect(orderFor('a b', 'x', { from: 1, to: 1 })[1]!.content).toContain('new words')
  })
  it('puts the answer in the place of the part, and keeps the space around it', () => {
    expect(withAnswer('A\n\n  part \n\nB', { from: 1, to: 12 }, 'new')).toBe('A\n\n  new \n\nB')
    expect(withAnswer('old', { from: 0, to: 3 }, '```markdown\n# New\n```')).toBe('# New'); expect(withAnswer('old', { from: 0, to: 3 }, '<text>\nnew\n</text>')).toBe('new')
    expect(withAnswer('a b', { from: 2, to: 2 }, 'new ')).toBe('a newb')
    expect(() => withAnswer('old', { from: 0, to: 3 }, '  ')).toThrow('unchanged')
  })
})
