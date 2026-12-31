import { describe, expect, it } from 'vitest'
import type { ModelSpec } from '@app/shared'
import { downloadsText, meant, offerText, programsText, type Fetched } from '../../src/app/asked.ts'

const one = (d: Partial<Fetched>): Fetched => ({ id: 'd', label: 'Gemma 4 12B', kind: 'model', state: 'running', bytes: 2 ** 30, totalBytes: 4 * 2 ** 30, bytesPerSecond: 10 * 2 ** 20, ...d })
const names = ['Gemma 4 12B', 'Gemma 4 E2B', 'Gemma 4 31B', 'Qwen3.5 0.8B', 'Muse Glimmer 30B'].map((name) => ({ name }))
const found = (said: string): string[] => meant(said, names).map((m) => m.name)

describe('what the app knows and a model may be told', () => {
  it('says what is being downloaded', () => {
    expect(downloadsText([])).toBe('Nothing is being downloaded.')
    expect(downloadsText([one({})])).toBe('Gemma 4 12B: 25% of 4.0 GB, 10 MB a second, about 5 minutes left.')
    expect(downloadsText([one({ state: 'waiting' }), one({ state: 'done', finishedAt: 0 })], 120_000)).toBe('Gemma 4 12B: waits for its turn.\nGemma 4 12B: finished 2 minutes ago.')
    expect(downloadsText([one({ state: 'done', finishedAt: 0 })], 4_000_000)).toBe('Nothing is being downloaded.')
  })
  it('names the programs once, without titles', () => {
    expect(programsText(['Edge', 'Edge', 'Word'])).toBe('Programs with a window open now: Edge, Word.')
    expect(programsText(null)).toContain('only')
  })
  it('finds a model by a name said aloud', () => {
    expect(found('Gemma 4 12B')).toEqual(['Gemma 4 12B'])
    expect(found('gemma twelve b')).toEqual(['Gemma 4 12B'])
    expect(found('install the Qwen three point five model')).toEqual(['Qwen3.5 0.8B'])
    expect(found('muse glimmer thirty b')).toEqual(['Muse Glimmer 30B'])
    expect(found('Gemma 4')).toEqual(['Gemma 4 12B', 'Gemma 4 E2B', 'Gemma 4 31B'])
    expect(found('llama')).toEqual([])
  })
  it('says size, licence and whether it fits', () => {
    const spec = { name: 'Gemma 4 12B', maker: 'Google', files: [{ bytes: 7 * 2 ** 30 }], license: { name: 'Apache 2.0', url: '', commercialUse: true } } as unknown as ModelSpec
    expect(offerText(spec, true)).toBe('Gemma 4 12B by Google: 7.0 GB to download, licence Apache 2.0. It fits on this computer.')
  })
})
