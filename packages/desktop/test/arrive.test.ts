import { describe, expect, it } from 'vitest'
import { ARRIVE, arriving } from '../src/renderer/src/lib/arrive.ts'

const t = (value: string): object => ({ type: 'text', value }), e = (tagName: string, ...children: object[]): object => ({ type: 'element', tagName, properties: {}, children })
interface L { type: string; tagName?: string; value?: string; properties?: { className?: string[] }; children?: L[] }
const words = (l: L): string => (l.type === 'text' ? l.value! : (l.children ?? []).map(words).join('')), fresh = (l: L): string[] => (l.properties?.className?.includes('new-word') ? [words(l).trim()] : (l.children ?? []).flatMap(fresh))
const run = (tree: object, born: number[], at: number): L => { arriving(born, () => at)()(tree as L); return tree as L }

describe('words that arrive', () => {
  it('fades in only what is new, and changes no letter', () => {
    const born: number[] = [], one = run({ type: 'root', children: [e('p', t('Two easy '), e('strong', t('days')))] }, born, 0)
    expect(words(one)).toBe('Two easy days'); expect(fresh(one)).toEqual(['Two', 'easy', 'days'])
    const two = run({ type: 'root', children: [e('p', t('Two easy '), e('strong', t('days on foot')))] }, born, ARRIVE.fresh)
    expect(words(two)).toBe('Two easy days on foot'); expect(fresh(two)).toEqual(['on', 'foot'])
  })
  it('leaves code and the gaps of a table alone', () => {
    const one = run({ type: 'root', children: [e('p', t(' See '), e('code', t('a b'))), t('\n'), e('table', t('\n'), e('tr', t('\n'), e('td', t('x'))))] }, [], 0)
    expect(fresh(one)).toEqual(['See', 'x']); expect(one.children![2]!.children![0]).toEqual({ type: 'text', value: '\n' }); expect(one.children![0]!.children!.at(-1)!.children).toEqual([{ type: 'text', value: 'a b' }]); expect(words(one)).toBe(' See a b\n\n\nx')
  })
  it('gives up on a very long piece', () => { const long = 'word '.repeat(ARRIVE.words + 1); expect(run({ type: 'root', children: [e('p', t(long))] }, [], 0).children![0]!.children).toEqual([{ type: 'text', value: long }]) })
})
