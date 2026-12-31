import { describe, expect, it } from 'vitest'
import type { AnswerStats, Message, MixPiece, Session } from '@app/shared'
import { limitOf, partsOf, pieceWords, setTo, takeTo, usualPair, whoWords } from '../src/renderer/src/lib/duo.ts'

const stats: AnswerStats = { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
const share = (modelId: string, half: 'strong' | 'light') => ({ modelId, half, calls: 1, readTokens: 1, cachedTokens: 0, writtenTokens: 1, seconds: 1 })
const name = (id: string): string => ({ s: 'Big', l: 'Small' })[id] ?? id
const piece = (p: Partial<MixPiece>): MixPiece => ({ id: 'p1', call: 'c1', title: 'T', what: 'W', where: '', check: '', state: 'done', by: 'light', tries: 1, ...p })

describe('two models in one chat', () => {
  it('reads an amount of money the way people write it', () => {
    expect([' ', '2', '0,50', '$ 3.456', '10000'].map(limitOf)).toEqual([null, 2, 0.5, 3.46, 10_000])
    expect(['0', '0.001', '-1', 'two', '10001', '1e3', '1.2.3'].map(limitOf)).toEqual(Array(7).fill(undefined))
  })
  it('the choice for the next message counts once', () => {
    setTo('a', 'light'); expect(takeTo('b')).toEqual({}); expect(takeTo('a')).toEqual({ to: 'light' }); expect(takeTo('a')).toEqual({})
  })
  it('a new chat shows the pair of the last one with this model, and never that of a schedule', () => {
    const s = (o: object): Session => ({ kind: 'chat', modelId: 's', ...o }) as Session, pair = { light: 'l' }
    expect(usualPair([s({ schedule: {} }), s({ pair }), s({})], 'chat', 's')).toBe(pair); expect(usualPair([s({}), s({ pair })], 'chat', 's')).toBeUndefined(); expect(usualPair([s({ pair })], 'work', 's')).toBeUndefined()
  })
  it('says who answered, why, and what was saved, and nothing where there is nothing to say', () => {
    expect(whoWords({ modelId: 's', stats }, name)).toEqual({ who: 'Big', why: '' })
    expect(whoWords({ modelId: 'l', mix: { by: 'light', chosen: 'rule', why: 'It is small talk.' }, stats: { ...stats, strongAloneUsd: 0.0001, shares: [share('l', 'light')] } }, name)).toEqual({ who: 'Small', why: ' Chosen because your message is small talk.' })
    const both = { modelId: 's', mix: { by: 'strong', chosen: 'app', why: 'x' } as const }, shares = [share('s', 'strong'), share('l', 'light')]
    expect(whoWords({ ...both, stats: { ...stats, shares, cost: { usd: 0.02, from: 'provider' }, strongAloneUsd: 0.11 } }, name)).toEqual({ who: 'Big with Small', why: expect.stringMatching(/^ The strong model alone would have cost about \$0\.11\.$/) })
    // Hardly less, or a price nobody knows: no promise.
    for (const cost of [{ usd: 0.1, from: 'provider' as const }, null]) expect(whoWords({ ...both, stats: { ...stats, shares, cost, strongAloneUsd: 0.11 } }, name).why).toBe('')
  })
  it('puts each piece below the call it came from, with its own steps, and says how it stands', () => {
    const step = (p: string | undefined, state = 'done'): object => ({ text: '', thinking: '', calls: [{ id: 'x', state }], ...(p ? { piece: p } : {}) })
    const m = { mix: { by: 'strong', chosen: 'app', why: '', pieces: [piece({}), piece({ id: 'p2', call: 'c2' })] }, steps: [step(undefined), step('p1'), step('p2'), step('p1')] } as unknown as Message
    expect(partsOf(m, 'c1').map((p) => [p.piece.id, p.steps.length])).toEqual([['p1', 2]]); expect(partsOf(m, 'c2').map((p) => p.steps.length)).toEqual([1]); expect(partsOf(m, 'none')).toEqual([])
    const words = (p: Partial<MixPiece>, asks = false): string => pieceWords({ piece: piece(p), steps: [step('p1', asks ? 'asking' : 'done')] as never })
    expect([words({}), words({ unchecked: true }), words({ by: 'strong' }), words({ state: 'working' }), words({ state: 'working', tries: 2 }), words({ state: 'working', by: 'strong', tries: 3 }), words({ state: 'working' }, true), words({ state: 'waiting' }), words({ state: 'refused' })])
      .toEqual(['Done', 'Done, not checked', 'Done by the strong model', 'Working', 'Second try', 'The strong model takes over', 'Needs your answer', '', 'You said no'])
  })
})
