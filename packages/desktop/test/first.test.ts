import { describe, expect, it, vi } from 'vitest'
import type { Download } from '@app/shared'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
const { comingWords } = await import('../src/renderer/src/ui/First.tsx')
const one = (d: Partial<Download> = {}): Download => ({ id: 'a', label: 'Small', kind: 'model', state: 'running', bytes: 0, totalBytes: 6e9, bytesPerSecond: 1e7, ...d })

describe('while the first model is on its way', () => {
  it('says how long it takes, and what happens with what was sent', () => {
    expect(comingWords([one()], true)).toEqual({ text: 'Small is on its way, about 10 minutes left. Your question is sent as soon as it is here.', can: 'see' })
    expect(comingWords([one({ state: 'waiting', bytesPerSecond: 0 })], false).text).toBe('Small is on its way. You can write already.')
  })
  it('never calls something on its way that stands still', () => {
    expect(comingWords([one({ state: 'paused' })], true)).toEqual({ text: 'Small is paused.', can: 'go on' })
    expect(comingWords([one({ state: 'waiting' }), one({ id: 'e', kind: 'engine', label: 'llama.cpp', state: 'failed', error: 'The disk is full.' })], true)).toEqual({ text: 'The program that runs the models did not arrive. The disk is full.', can: 'again' })
  })
})
