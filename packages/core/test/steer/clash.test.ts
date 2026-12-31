import { clashes, type ClashState } from '@app/shared'
import { describe, expect, it } from 'vitest'

const fresh: ClashState = { settings: { learns: true, tries: true, checks: true, autoCloud: 'ask', smallModelId: null, mainModelId: null, unloadAfterMinutes: 10 }, own: [], beside: 0, away: 0, cloud: 0 }
const ids = (more: Partial<ClashState>, settings: Partial<ClashState['settings']> = {}): string[] => clashes({ ...fresh, ...more, settings: { ...fresh.settings, ...settings } }).map((c) => c.id)

describe('settings that can’t work together', () => {
  it('reports nothing on a fresh start, with no model, one of its own or two', () => {
    expect(ids({})).toEqual([]); expect(ids({ own: ['a'] })).toEqual([]); expect(ids({ own: ['a', 'b'] })).toEqual([])
  })
  it('says that nothing is tried, checked or improved with only models elsewhere, and stops saying it with one here', () => {
    expect(ids({ away: 2 })).toEqual(['tries-model', 'better-model', 'checks-model'])
    expect(ids({ away: 2, own: ['a'] })).toEqual([])
    // A model of another program can check, but small tasks need one the app runs itself.
    expect(ids({ beside: 1 })).toEqual(['tries-model', 'better-model'])
    expect(ids({ away: 1 }, { tries: false, checks: false })).toEqual(['better-model'])
  })
  it('says that a model that leaves within three minutes is never there for quiet work', () => {
    for (const unloadAfterMinutes of [1, 2, 3]) expect(ids({ own: ['a'] }, { unloadAfterMinutes })).toEqual(['unload-soon'])
    for (const unloadAfterMinutes of [0, 5]) expect(ids({ own: ['a'] }, { unloadAfterMinutes })).toEqual([])
  })
  it('knows that the small tasks come from learning', () => {
    expect(ids({ own: ['a'] }, { learns: false })).toEqual(['tries-learns']); expect(ids({ own: ['a'] }, { learns: false, tries: false })).toEqual([])
  })
  it('says that two models on this computer would take turns, until one runs elsewhere', () => {
    const two = { own: ['a', 'b'] }
    expect(ids(two, { smallModelId: 'b' })).toEqual(['small-turns']); expect(ids(two, { smallModelId: 'a' })).toEqual([])
    expect(ids({ ...two, away: 1 }, { smallModelId: 'b' })).toEqual([])
  })
  it('says that nobody can be asked only when the app was told to ask by itself', () => {
    expect(ids({ own: ['a'] }, { autoCloud: 'own' })).toEqual(['cloud-none']); expect(ids({ own: ['a'], away: 1 }, { autoCloud: 'own' })).toEqual(['cloud-none']); expect(ids({ own: ['a'], away: 1, cloud: 1 }, { autoCloud: 'own' })).toEqual([])
  })
})
