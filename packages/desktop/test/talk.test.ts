import { beforeAll, describe, expect, it, vi } from 'vitest'

let sound: typeof import('../src/renderer/src/talk/sound')
// The sound belongs to the window, and the window remembers things in the browser's own store.
beforeAll(async () => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }); sound = await import('../src/renderer/src/talk/sound') })

describe('the sound of a talk', () => {
  it('reads the numbers of the service', () => {
    const { samples } = sound, sent = Int16Array.from([0, 1, -1, 32_767, -32_768, 16_384])
    expect([...samples(Buffer.from(sent.buffer).toString('base64'))]).toEqual([...sent].map((v) => v / 32_768)); expect(samples('')).toHaveLength(0)
  })
  it('gives a loudness between 0 and 1', () => {
    const { loudness } = sound, of = (v: number): number => loudness(new Float32Array(512).fill(v))
    expect([of(0), of(1)]).toEqual([0, 1]); expect(of(0.05)).toBeGreaterThan(0.4); expect(of(0.05)).toBeLessThan(0.8); expect(loudness(new Float32Array(0))).toBe(0)
  })
})
