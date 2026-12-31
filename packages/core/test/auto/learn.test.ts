import { beforeEach, describe, expect, it } from 'vitest'
import type { Effort } from '@app/shared'
import { Learner, type Case } from '../../src/auto/learn.ts'

const DAY = 86_400_000, LEVELS: Effort[] = ['off', 'short', 'high']
let now = 0, disk: unknown = null, l: Learner
const open = (): Learner => new Learner({ read: () => disk, write: (k) => { disk = JSON.parse(JSON.stringify(k)) }, now: () => now })
beforeEach(() => { now = Date.parse('2027-01-10T12:00:00Z'); disk = null; l = open() })
const add = (n: number, more: Partial<Case> = {}): void => { for (let i = 0; i < n; i++) l.add({ at: now, kind: 'sums', weight: 1, model: 'g', effort: 'short', tokens: 500, seconds: 5, ...more }, LEVELS) }
const level = (): Effort | undefined => l.level('g', 'sums', 1)

describe('learning', () => {
  it('changes nothing before eight cases', () => { add(7, { sign: 'wrong' }); expect(level()).toBeUndefined(); add(1, { sign: 'wrong' }); expect(level()).toBe('high') })
  it('goes up one level at a time, and never to the longest', () => {
    const all: Effort[] = ['off', 'short', 'low', 'high', 'max']
    for (let i = 0; i < 8; i++) l.add({ at: now, kind: 'sums', weight: 1, model: 'g', effort: 'off', tokens: 1, seconds: 1, sign: 'wrong' }, all)
    expect(level()).toBe('short')
    for (let i = 0; i < 40; i++) l.add({ at: ++now, kind: 'sums', weight: 1, model: 'g', effort: level()!, tokens: 1, seconds: 1, sign: 'wrong' }, all)
    expect(level()).toBe('high')
  })
  it('silence is not enough to think less, the small tasks have to show it too', () => {
    add(30); expect(level()).toBeUndefined()
    add(7, { own: true, effort: 'off' }); expect(level()).toBeUndefined()
    add(1, { own: true, effort: 'off' }); add(1); expect(level()).toBe('off')
    expect(l.view().steps[0]).toMatchObject({ from: 'short', to: 'off', state: 'watching' })
  })
  it('small tasks that fail with less thinking leave everything as it is', () => { add(20); add(4, { own: true, effort: 'off', sign: 'wrong' }); add(12, { own: true, effort: 'off' }); add(1); expect(level()).toBeUndefined() })
  it('watches a change and takes it back when it gets worse, and doesn\'t try the same again soon', () => {
    add(10); add(8, { own: true, effort: 'off' }); add(1); expect(level()).toBe('off')
    now += 1_000; add(5, { effort: 'off' }); add(3, { effort: 'off', sign: 'wrong' })
    expect(level()).toBe('short'); expect(l.view().steps[0]!.state).toBe('back')
    now += 1_000; add(12); add(9, { own: true, effort: 'off' }); add(1); expect(level()).toBe('short')
  })
  it('keeps a change that stays good', () => { add(10); add(8, { own: true, effort: 'off' }); add(1); now += 1_000; add(8, { effort: 'off' }); expect(level()).toBe('off'); expect(l.view().steps[0]!.state).toBe('kept') })
  it('never goes below the short level for work with tools', () => { const w = { kind: 'work' } as const; add(10, w); add(10, { ...w, own: true, effort: 'off' }); add(1, w); expect(l.level('g', 'work', 1)).toBeUndefined(); expect(l.open('g', LEVELS, () => true)).toEqual([]) })
  it('old cases fade', () => { add(8, { sign: 'wrong' }); expect(l.results()).toHaveLength(1); now += 90 * DAY; expect(l.results()).toEqual([]); add(3); expect(l.results()).toEqual([]) })
  it('a complaint that comes later is put on the answer before', () => { let c!: Case; for (let i = 0; i < 8; i++) { c = l.add({ at: now, kind: 'sums', weight: 1, model: 'g', effort: 'short', tokens: 1, seconds: 1 }, LEVELS); l.mark(c, 'wrong', LEVELS) } expect(level()).toBe('high') })
  it('easy tasks that had to be handed over were graded wrong, and count for the heavier work', () => {
    add(5, { weight: 0 }); expect(l.lift('sums')).toBe(0)
    add(4, { weight: 0, sign: 'handed' }); expect(l.lift('sums')).toBeGreaterThan(0.1); expect(l.lift('sums')).toBeLessThanOrEqual(0.15); expect(l.lift('code')).toBe(0)
    expect(l.view().harder).toEqual(['sums']); expect((disk as { cases: Case[] }).cases.filter((c) => c.weight === 1)).toHaveLength(4)
  })
  it('one that is handed over now and then changes nothing', () => { add(18, { weight: 0 }); add(1, { weight: 0, sign: 'handed' }); expect(l.lift('sums')).toBe(0) })
  it('stays after a restart, and "forget" leaves nothing', () => {
    add(8, { sign: 'wrong' }); l = open(); expect(level()).toBe('high')
    l.forget(); l = open(); expect(level()).toBeUndefined(); expect(l.view()).toEqual({ answers: 0, tries: 0, steps: [], harder: [] }); expect(JSON.stringify(disk)).toBe('{"cases":[],"levels":{},"steps":[]}')
  })
  it('a model that is removed takes its cases with it', () => { add(8, { sign: 'wrong' }); add(2, { model: 'other' }); l.drop('g'); expect(level()).toBeUndefined(); expect(l.view().answers).toBe(2) })
})
