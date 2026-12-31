import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Place } from '../../src/agent/place.ts'
import { plansIn, readPlan, savePlan, tickPlan } from '../../src/plan/files.ts'
import { keepEnds, tick } from '../../src/plan/write.ts'

describe('a tick', () => {
  it('changes one letter, in every kind of list, and leaves line ends alone', () => {
    const text = '# Plan\r\n- [ ] one\r\n  * [x] two\n1. [ ] three\r\n> - [X] four'
    expect(tick(text, 2, true)).toBe(text.replace('- [ ] one', '- [x] one')); expect(tick(text, 3, false)).toBe(text.replace('[x] two', '[ ] two'))
    expect(tick(text, 4, true)).toBe(text.replace('1. [ ]', '1. [x]')); expect(tick(text, 5, false)).toBe(text.replace('[X]', '[ ]')); expect(tick(text, 5, true)).toBe(text)
  })
  it('touches nothing that is no task', () => { for (const l of ['[ ] x', '- [] x', '- [ ](link)', '- x [ ] y', '', '- [y] x']) expect(() => tick(l, 1, true), l).toThrow(); expect(() => tick('- [ ] a', 2, true)).toThrow() })
})
it('lines nobody touched keep their ends', () => {
  expect(keepEnds('a\r\nb\nc\r\n', 'a\nb\nc\n')).toBe('a\r\nb\nc\r\n'); expect(keepEnds('a\r\nb\nc\r\n', 'a\nnew\nb\nc\n')).toBe('a\r\nnew\r\nb\nc\r\n')
  expect(keepEnds('a\nb', 'a\nb\n')).toBe('a\nb\n'); expect(keepEnds('a\r\nb', '')).toBe(''); expect(keepEnds('', 'x\ny')).toBe('x\ny'); expect(keepEnds('a\na\n', 'a\n')).toBe('a\n')
})
describe('files', () => {
  let base: string, place: Place
  const at = (n: string): string => path.join(base, 'p', n), put = (n: string, t: string): void => { mkdirSync(path.dirname(at(n)), { recursive: true }); writeFileSync(at(n), t) }
  beforeAll(() => {
    base = mkdtempSync(path.join(tmpdir(), 'plan-')); mkdirSync(path.join(base, 'other')); writeFileSync(path.join(base, 'other', 'out.md'), 'secret')
    put('README.md', '- [ ] a\r\n- [ ] b\r\n'); put('plans/x.md', 'x'); put('src/deep/n.markdown', 'n'); put('node_modules/m.md', 'm'); put('.git/n.md', 'g'); put('a.txt', 't'); put('.ssh/n.md', 's')
    symlinkSync(path.join(base, 'other'), at('way-out'), 'junction'); place = new Place(at(''))
  })
  afterAll(() => rmSync(base, { recursive: true, force: true }))
  it('lists plans first, without packages, git and links', async () => expect(await plansIn(place)).toEqual(['plans/x.md', 'README.md', 'src/deep/n.markdown']))
  it('opens nothing but Markdown of this folder', () => { for (const n of ['../other/out.md', 'way-out/out.md', 'a.txt', '.git/n.md', '.ssh/n.md', path.join(base, 'other', 'out.md'), '//server/x.md', 'a\0.md', 'missing.md', 'a.txt:x.md']) { expect(() => readPlan(place, n), n).toThrow(); expect(() => savePlan(place, n, '', 'x'), n).toThrow() } })
  it('ticks and saves only over the text that was seen', () => {
    const first = readPlan(place, 'README.md')!; expect(readPlan(place, 'README.md', first.mark)).toBeNull()
    const ticked = tickPlan(place, 'README.md', first.mark, 2, true); expect(readFileSync(at('README.md'), 'utf8')).toBe('- [ ] a\r\n- [x] b\r\n')
    expect(() => tickPlan(place, 'README.md', first.mark, 1, true)).toThrow('changed'); expect(savePlan(place, 'README.md', first.mark, 'mine')).toEqual({ clash: ticked }); expect(readFileSync(at('README.md'), 'utf8')).toBe(ticked.text)
    expect(savePlan(place, 'README.md', ticked.mark, '- [ ] a\nnew\n- [x] b\n')).toHaveProperty('saved'); expect(readFileSync(at('README.md'), 'utf8')).toBe('- [ ] a\r\nnew\r\n- [x] b\r\n')
  })
})
