import { describe, expect, it } from 'vitest'
import { fitting, pickTip, TIPS, type TipsKept, type TipState } from '../../src/tips/tips.ts'

const state = (change: Partial<TipState> = {}): TipState => ({
  used: [], keys: { glance: false, words: false }, quiet: false, web: true, sessions: [], services: [], phones: 0, models: 1, plainLook: true, stronger: null,
  speech: { inUse: false, better: { id: 'big', bytes: 2 } }, talk: { voice: false, byName: false, voices: 0 },
  draw: { models: [], loras: 0, offered: [{ id: 'unfamiliar-one', name: 'New One', abilities: ['Readable lettering'], bytes: 7, fits: true }, { id: 'too-big', name: 'Too Big', abilities: ['Wide panoramas'], bytes: 4, fits: false }] },
  engines: 1, newerEngine: false, newerPictures: false, raced: false, tested: false, schedules: 0, memories: 0, ownBots: false, ...change,
})
const ids = (s: TipState): string[] => fitting(s).map((t) => t.id)

describe('the tips under a new chat', () => {
  it('say only what is true for this person and this computer', () => {
    expect(ids(state())).not.toContain('speech')
    expect(ids(state({ speech: { inUse: true, better: { id: 'big', bytes: 2 } } }))).toContain('speech')
    expect(ids(state())).toContain('picture unfamiliar-one')
    expect(ids(state())).not.toContain('picture too-big')
    expect(ids(state({ draw: null }))).not.toContain('picture unfamiliar-one')
    expect(ids(state({ phones: 1, schedules: 2, memories: 1, plainLook: false, used: ['talk'] }))).not.toEqual(expect.arrayContaining(['phone']))
    for (const id of ['phone', 'schedules', 'memory', 'look', 'talk']) expect(ids(state({ phones: 1, schedules: 2, memories: 1, plainLook: false, used: ['talk'] }))).not.toContain(id)
    expect(fitting(state()).find((t) => t.id === 'picture unfamiliar-one')!.get).toEqual({ what: 'picture', id: 'unfamiliar-one', bytes: 7 })
  })
  it('come by chance, and none twice before all that fit were seen', () => {
    const s = state(), all = ids(s)
    let kept: TipsKept | null = null
    const seen: string[] = []
    for (let i = 0; i < all.length; i++) { const next = pickTip(s, kept, () => 0.7); kept = next.kept; seen.push(next.tip!.id) }
    expect([...seen].sort()).toEqual([...all].sort())
    const again = pickTip(s, kept, () => 0.999)
    expect(again.tip!.id).not.toBe(seen.at(-1))
    expect(again.kept.seen).toEqual([again.tip!.id])
  })
  it('never bring back what was put away', () => {
    const s = state(), gone = ids(s).filter((id) => id !== 'keys')
    for (let i = 0; i < 3; i++) expect(pickTip(s, { seen: [], gone }).tip!.id).toBe('keys')
    expect(pickTip(s, { seen: [], gone: [...gone, 'keys'] }).tip).toBeNull()
  })
  it('let news of a model come first, once', () => {
    const s = state({ news: [{ id: 'm', name: 'Muse 2', text: 'It is new.', repo: 'a/b' }] })
    const first = pickTip(s, null)
    expect(first.tip).toMatchObject({ id: 'model m', name: 'New: Muse 2', look: { screen: 'store', deep: 'a%2Fb' } })
    expect(pickTip(s, first.kept).tip!.id).not.toBe('model m')
  })
  it('are one short sentence or two, without exclamation marks, each with its own name', () => {
    expect(new Set(TIPS.map((t) => t.id)).size).toBe(TIPS.length)
    for (const t of TIPS) { expect(t.text.length, t.id).toBeLessThan(120); expect(t.text + t.name, t.id).not.toContain('!') }
  })
})
