import type { Research } from '@app/shared'
import { describe, expect, it } from 'vitest'
import { aboutTime, progressText, stageOf } from '../src/renderer/src/lib/progress.ts'

const run = (more: Partial<Research> = {}): Research => ({ task: 'x', size: 'normal', state: 'working', phase: 'read', questions: [], pagesRead: 0, sourcesUsed: 0, wishes: [], secondsLeft: null, ...more })

describe('how long a research takes', () => {
  it('is said as a guess, coarser the longer it is', () => {
    expect([20, 200, 13 * 60, 58 * 60, 95 * 60, 3 * 3_600].map(aboutTime)).toEqual(['about a minute', 'about 3 minutes', 'about 15 minutes', 'about 1 h', 'about 1 h 40 min', 'about 3 h'])
  })
})
describe('how far a research is', () => {
  it('tells pages and time in one sentence, and only what is known', () => {
    expect(progressText(run())).toBe('')
    expect(progressText(run({ secondsLeft: 1_500 }))).toBe('About 25 minutes left')
    expect(progressText(run({ pagesRead: 1, sourcesUsed: 1 }))).toBe('1 page read')
    expect(progressText(run({ pagesRead: 11, sourcesUsed: 8, secondsLeft: 420 }))).toBe('11 pages read, 8 of them useful, about 7 minutes left')
  })
  it('promises no time while it rests', () => { expect(progressText(run({ state: 'paused', pagesRead: 11, sourcesUsed: 8, secondsLeft: 420 }))).toBe('11 pages read, 8 of them useful') })
  it('goes through five steps', () => {
    expect((['task', 'plan', 'read', 'outline', 'write', 'check'] as const).map((phase) => stageOf(run({ phase })))).toEqual([0, 1, 2, 3, 3, 4])
    expect(stageOf(run({ phase: 'check', state: 'done' }))).toBe(5)
  })
})
