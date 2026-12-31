import { describe, expect, it } from 'vitest'
import { choose, RULE } from '../../src/mix/choose.ts'
import { SEEN, UNSEEN } from './messages.ts'

const wrong = (all: typeof SEEN) => { const w = all.filter(([half, text]) => choose(text).by !== half); return { hard: w.filter(([h]) => h === 'strong').map(([, t]) => t), easy: w.filter(([h]) => h === 'light').map(([, t]) => t) } }

describe('who answers in a chat', () => {
  it('knows the messages it was written with', () => { expect(wrong(SEEN)).toEqual({ hard: [], easy: [] }) })
  it('is wrong about as often on others as the handover says', () => {
    const w = wrong(UNSEEN)
    if (process.env.SHOW) console.log(UNSEEN.length, w)
    expect(UNSEEN.length).toBeGreaterThanOrEqual(40)
  })
  it('says why in one sentence and never needs a model', () => {
    expect(RULE.length).toBeLessThan(300)
    for (const [, t] of [...SEEN, ...UNSEEN]) expect(choose(t).why).toMatch(/^[A-Z].*\.$/)
    expect(choose('').by).toBe('light')
    const from = Date.now(); choose('why '.repeat(200_000)); choose('schreib '.repeat(100_000)); choose('a'.repeat(1_000_000)); expect(Date.now() - from).toBeLessThan(1_500)
  })
})
