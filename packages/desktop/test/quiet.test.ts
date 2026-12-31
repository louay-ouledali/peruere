import { expect, it } from 'vitest'
import { beyond, quietly } from '../src/main/quiet.ts'

it('a window is only quiet in a copy from the source with a folder of its own', () => {
  expect(quietly({ APP_DATA_DIR: 'x', APP_QUIET: 'outside' }, false)).toBe('outside'); expect(quietly({ APP_DATA_DIR: 'x', APP_QUIET: 'shown' }, false)).toBe('shown')
  for (const [env, packaged] of [[{ APP_DATA_DIR: 'x', APP_QUIET: 'outside' }, true], [{ APP_QUIET: 'outside' }, false], [{ APP_DATA_DIR: '', APP_QUIET: 'outside' }, false], [{ APP_DATA_DIR: 'x' }, false], [{ APP_DATA_DIR: 'x', APP_QUIET: '1' }, false]] as const) expect(quietly(env, packaged)).toBeNull()
})
it('outside is left of every screen', () => { for (const all of [[{ x: 0, y: 0 }], [{ x: 0, y: 0 }, { x: -2560, y: -300 }], [{ x: 0, y: 0 }, { x: 1920, y: 0 }]]) { const p = beyond(all, 1440); for (const s of all) expect(p.x + 1440).toBeLessThan(s.x) } })
