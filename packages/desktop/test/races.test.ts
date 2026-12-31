import { expect, it, vi } from 'vitest'
import type { EngineRace, Fit, InstalledModel, ModelSpec } from '@app/shared'

vi.stubGlobal('window', { bridge: {} })
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
const { gains, raceSays, worthSaying } = await import('../src/renderer/src/lib/races.ts')
const speeds = { version: 'b1', read: 100, write: 10 }
const race = (better: EngineRace['better'], more: Partial<EngineRace> = {}): EngineRace => ({ modelId: 'big', at: '', usual: speeds, other: speeds, better, ...more })

it('offers the second engine only to models with experts in the RAM', () => {
  const layout = (expertBytes: number) => ({ layers: 40, denseBytes: 1, expertBytes, lookupBytes: 0 }), model = (bytes: number | null) => ({ facts: { layout: bytes === null ? null : layout(bytes) } }) as InstalledModel
  const split = { placement: 'split' } as Fit, card = { placement: 'card' } as Fit
  expect([gains(model(9), undefined, split), gains(model(0), undefined, split), gains(model(9), undefined, card), gains(model(9), undefined, undefined), gains(model(null), undefined, split)]).toEqual([true, false, false, false, false])
  // What the catalogue says about a model counts more than what its file says.
  expect(gains(model(null), { layout: layout(9) } as ModelSpec, split)).toBe(true)
})
it('says what the test found', () => {
  expect(raceSays(undefined)).toBe('Not tested on this computer yet.')
  expect(raceSays(race('ik_llama.cpp'))).toBe('Tested on this computer: faster with ik_llama.cpp.')
  expect(raceSays(race(null))).toBe('Tested on this computer: both are about as fast.')
})
it('gives the hint under an answer only where a test showed it and nobody decided yet', () => {
  expect(worthSaying(race('ik_llama.cpp'), 'auto', true)).toBe(true)
  expect(worthSaying(race('ik_llama.cpp'), undefined, true)).toBe(true)
  for (const [r, chosen, there] of [[undefined, 'auto', true], [race(null), 'auto', true], [race('llama.cpp'), 'auto', true], [race('ik_llama.cpp', { told: true }), 'auto', true], [race('ik_llama.cpp'), 'ik_llama.cpp', true], [race('ik_llama.cpp'), 'auto', false]] as const) expect(worthSaying(r, chosen, there)).toBe(false)
})
