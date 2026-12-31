import { expect, it } from 'vitest'
import { blanksIn, nextBlank, PROMPT_LIMITS, READY } from '@app/shared'
import { Prompts } from '../src/prompts.ts'

const make = (): Prompts => { let kept: unknown = null; return new Prompts({ read: () => kept, write: (k) => { kept = k }, onChange: () => {} }) }
it('those of the app can be changed and come back, and names stay apart', () => {
  const p = make(); expect(p.list()).toEqual(READY); expect(() => p.remove('app-repair')).toThrow('stays')
  expect(p.save({ id: 'app-repair', name: 'Fix it', text: 'Do.' })).toMatchObject({ from: 'changed', work: true }); p.remove('app-repair'); expect(p.list()).toEqual(READY)
  const mine = p.save({ name: ' My  words ', text: 'x' }); expect(mine).toMatchObject({ name: 'My words', from: 'user' }); expect(p.list()[0]!.id).toBe(mine.id); expect(() => p.save({ name: 'translate', text: 'x' })).toThrow('already'); expect(() => p.save({ id: 'nobody', name: 'a', text: 'x' })).toThrow('no longer')
  p.save({ id: mine.id, name: 'My words', text: 'y' }); p.remove(mine.id); expect(p.list()).toEqual(READY)
})
it('blanks are found one after the other', () => {
  const t = 'a {{one}} b {{ two }}'; expect(blanksIn(t).map((b) => b.name)).toEqual(['one', 'two']); expect(nextBlank(t, 0)).toMatchObject({ at: 2, end: 9 }); expect(nextBlank(t, 9)).toMatchObject({ at: 12 }); expect(nextBlank(t, 21)).toMatchObject({ at: 2 }); expect(nextBlank('{ {x} }', 0)).toBeNull()
})
it('what comes with the app is short, and repairing a fault begins with a test', () => {
  for (const r of READY) { expect(r.name.length).toBeLessThanOrEqual(PROMPT_LIMITS.name); expect(r.text).not.toMatch(/[\u2014\u2192\u00b7]/) }
  const { text, work } = READY.find((r) => r.id === 'app-repair')!; expect(work).toBe(true); expect(text.indexOf('test that shows the fault')).toBeLessThan(text.indexOf('Repair the cause'))
})
