import { secondsFor, thinkRoom, thinkTokens, type Effort } from '@app/shared'
import { describe, expect, it } from 'vitest'
import { answerLimit, APART, aside, copies, effortBody, launchArgs, levelFor } from '../../src/engine/args.ts'
import { DEFAULTS } from '../../src/tuning/place.ts'

describe('starting the engine', () => {
  it('keeps the copies of earlier states below about 1 GB, but never fewer than three', () => {
    expect([0, 20e6, 52e6, 157e6, 630e6, 1e9, 5e9].map(copies)).toEqual([16, 16, 16, 6, 3, 3, 3])
  })
  it('always limits what can grow in RAM', () => {
    const model = { id: 'm', specId: null, name: 'M', files: [{ path: 'm.gguf', bytes: 1, role: 'weights' as const }], bytes: 1, facts: {} as never, downloaded: false, addedAt: '' }
    const a = launchArgs({ model, tuning: DEFAULTS, placed: { placement: 'card' } as never, backend: 'cuda', experts: false, drafts: false, port: 1, fixedBytes: 1e9 })
    for (const [name, value] of [['-ctxcp', '3'], ['-cram', '1024'], ['-lm', 'mmap'], ['--host', '127.0.0.1']] as const) expect(a[a.indexOf(name) + 1]).toBe(value)
  })
  it('sets the points to go back to closer together than the engine does by itself, and gives chats aside more room only where there is plenty', () => {
    const model = { id: 'm', specId: null, name: 'M', files: [{ path: 'm.gguf', bytes: 1, role: 'weights' as const }], bytes: 1, facts: {} as never, downloaded: false, addedAt: '' }
    const a = launchArgs({ model, tuning: DEFAULTS, placed: { placement: 'card', ramRoom: 18e9 } as never, backend: 'cuda', experts: false, drafts: false, port: 1, fixedBytes: 157e6 })
    expect([a[a.indexOf('-cms') + 1], a[a.indexOf('-cram') + 1], a[a.indexOf('-ctxcp') + 1]]).toEqual([String(APART), '3072', '6'])
    expect(([['card', 18e9], ['card', 9e9], ['card', 4e9], ['split', 18e9]] as const).map(([placement, ramRoom]) => aside({ placement, ramRoom } as never))).toEqual([3_072, 2_048, 1_024, 1_024])
    // Never more than a quarter of what is free.
    expect([20e9, 8e9, 2.2e9, 0.5e9].map((free) => aside({ placement: 'card', ramRoom: 18e9 } as never, free))).toEqual([3_072, 1_792, 512, 256])
  })
  it('loads the part that sees only when it is needed, and on the card only with room to spare', () => {
    const placed = (modelOnCard: number, placement = 'card') => ({ placement, cardRoom: 10.8e9, memory: { modelOnCard, contextOnCard: 0.5e9, workOnCard: 0.7e9 } }) as never
    const model = { id: 'm', specId: null, name: 'M', files: [{ path: 'm.gguf', bytes: 1, role: 'weights' as const }, { path: 'eyes.gguf', bytes: 0.7e9, role: 'vision' as const }], bytes: 1, facts: {} as never, downloaded: false, addedAt: '' }
    const plan = { model, tuning: DEFAULTS, placed: placed(9e9), backend: 'cuda' as const, experts: false, drafts: false as const, port: 1, fixedBytes: 1e9 }
    expect(launchArgs(plan)).not.toContain('--mmproj')
    const a = launchArgs({ ...plan, pictures: true })
    expect(a.slice(a.indexOf('--mmproj'))).toEqual(['--mmproj', 'eyes.gguf', '--no-mmproj-offload'])
    expect(launchArgs({ ...plan, placed: placed(3e9), pictures: true })).not.toContain('--no-mmproj-offload')
    expect(launchArgs({ ...plan, placed: placed(3e9, 'split'), pictures: true })).toContain('--no-mmproj-offload')
    expect(launchArgs({ ...plan, placed: placed(3e9), backend: 'cpu', pictures: true })).toContain('--no-mmproj-offload')
    expect(launchArgs({ ...plan, model: { ...model, files: model.files.slice(0, 1) }, pictures: true })).not.toContain('--mmproj')
  })
  it('starts each kind of draft the way the engine wants it, and reads in small pieces on a full card', () => {
    const files = [{ path: 'm.gguf', bytes: 1, role: 'weights' as const }, { path: 'draft.gguf', bytes: 1, role: 'draft' as const, draft: 'dflash2' as const }]
    const model = { id: 'm', specId: null, name: 'M', files, bytes: 1, facts: {} as never, downloaded: false, addedAt: '' }
    const plan = { model, tuning: { ...DEFAULTS, batchTokens: 256 }, placed: { placement: 'card' } as never, backend: 'cuda' as const, experts: false, drafts: true, port: 1, fixedBytes: 1e9 }
    const after = (a: string[], name: string): string | undefined => (a.includes(name) ? a[a.indexOf(name) + 1] : undefined)
    const flash = launchArgs({ ...plan, draft: { kind: 'dflash2', tokens: 4 } }), own = launchArgs({ ...plan, model: { ...model, files: files.slice(0, 1) }, drafts: true, draft: { kind: 'mtp', tokens: 3, sure: 0.1 } })
    expect([after(flash, '--spec-type'), after(flash, '--spec-draft-n-max'), after(flash, '--spec-draft-p-min')]).toEqual(['draft-dflash2', '4', undefined]); expect(flash).toContain('draft.gguf')
    expect([after(own, '--spec-type'), after(own, '--spec-draft-n-max'), after(own, '--spec-draft-p-min')]).toEqual(['draft-mtp', '3', '0.1'])
    expect(after(flash, '-ub')).toBe('256')
    expect(launchArgs({ ...plan, tuning: { ...plan.tuning, drafts: false } }).join(' ')).not.toContain('spec-type')
  })
})

describe('how much it thinks', () => {
  const S = { thinking: { temperature: 1, top_p: 0.95, presence_penalty: 1.5 }, plain: { temperature: 0.7, top_p: 0.8, presence_penalty: 1.5 } } as never
  const all: Effort[] = ['off', 'short', 'low', 'high', 'max']
  it('has a short level, ended with words that lead to the deed', () => {
    const short = effortBody('short', { efforts: all }, S), low = effortBody('low', { efforts: all }, S)
    expect(short).toMatchObject({ thinking_budget_tokens: 512, reasoning_budget_message: '\n\nI have enough to act now.\n', reasoning_effort: 'low' }); expect(low.reasoning_budget_message).not.toBe(short.reasoning_budget_message)
    expect(effortBody('short', { efforts: ['off', 'short', 'high'], think: { short: 128 } }, S)).toMatchObject({ thinking_budget_tokens: 128 })
    expect(effortBody('short', { efforts: ['off', 'short', 'high'] }, S)).not.toHaveProperty('reasoning_effort')
    expect([thinkTokens('high', { high: 10_000, max: 10_000 }), thinkTokens('max', { high: 10_000, max: 10_000 })]).toEqual([10_000, 10_000])
  })
  it('takes the nearest level at or below for old chats, and never a higher one while there is a lower', () => {
    expect(levelFor('low', ['off', 'short', 'high'])).toBe('short'); expect(levelFor('short', ['off', 'high'])).toBe('off'); expect(levelFor('short', ['low', 'high', 'max'])).toBe('low'); expect(levelFor('max', ['off', 'high'])).toBe('high'); expect(levelFor('high', [])).toBe('off')
  })
  it('punishes repeated words only when there are no tools, because a call repeats names and paths', () => {
    for (const e of ['off', 'high'] as const) { expect(effortBody(e, { efforts: all }, S)).toMatchObject({ presence_penalty: 1.5 }); expect(effortBody(e, { efforts: all }, S, { tools: true })).toMatchObject({ presence_penalty: 0 }) }
  })
  it('lets the usual time shorten everything but the longest level, and a time the user set shorten all', () => {
    expect((['short', 'high', 'max'] as const).map((e) => secondsFor(e, 'usual'))).toEqual([300, 300, null]); expect(secondsFor('max', 60)).toBe(60); expect(secondsFor('max', null)).toBeNull()
  })
  it('makes tokens out of the time the user allows, never more than the level has', () => {
    expect(thinkRoom('high', { seconds: 60, write: 50 })).toBe(4_500); expect(thinkRoom('short', { seconds: 60, write: 50 })).toBe(512); expect(thinkRoom('high', { seconds: 30, write: 0.5 })).toBe(64)
    expect(thinkRoom('high', { seconds: null, write: 50 })).toBe(thinkTokens('high')); expect(effortBody('high', { efforts: all }, S, { most: 4_500 })).toMatchObject({ thinking_budget_tokens: 4_500 })
    expect(answerLimit(1_000, 100_000)).toBe(9_192); expect(answerLimit(1_000, 100)).toBe(256)
  })
})
