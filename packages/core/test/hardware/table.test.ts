import { describe, expect, it } from 'vitest'
import { bandwidthOf, CARDS, ratedVram } from '../../src/hardware/bandwidth.ts'
import { isShared, memoryLayout, type Module } from '../../src/hardware/common.ts'

const GB = 1024 ** 3
describe('memory speed of known cards', () => {
  it.each([
    ['nvidia', 'NVIDIA GeForce RTX 5070 Ti Laptop GPU', 12 * GB, 672e9],
    ['nvidia', 'NVIDIA GeForce RTX 5070 Ti', 16 * GB, 896e9],
    ['nvidia', 'GB205M [GeForce RTX 5070 Ti Mobile]', null, 672e9],
    ['nvidia', 'NVIDIA GeForce RTX 3080', 10 * GB, 760e9],
    ['amd', 'AMD Radeon RX 7900 XTX', 24 * GB, 960e9],
    ['amd', 'Navi 31 [Radeon RX 7900 XT/7900 XTX/7900 GRE/7900M]', 24 * GB, 960e9],
    ['amd', 'Navi 21 [Radeon RX 6800/6800 XT / 6900 XT]', 16 * GB, 512e9],
    ['intel', 'Intel(R) Arc(TM) A770 Graphics', 16 * GB, 560e9],
    ['apple', 'Apple M4 Max', null, 546e9, 40],
    ['apple', 'Apple M4 Max', null, 410e9, 32],
  ] as const)('%s %s', (vendor, name, vram, expected, cores?: number) => {
    expect(bandwidthOf(vendor, name, vram, cores ?? null)).toBe(expected)
  })
  it.each([
    ['nvidia', 'NVIDIA GeForce RTX 3080', 12 * GB],
    ['nvidia', 'NVIDIA GeForce RTX 4060', 8 * GB],
    ['nvidia', 'NVIDIA GeForce RTX 3080 Laptop GPU', 16 * GB],
    ['amd', 'Navi 31 [Radeon RX 7900 XT/7900 XTX/7900 GRE/7900M]', 16 * GB],
    ['amd', 'Navi 31 [Radeon RX 7900 XT/7900 XTX/7900 GRE/7900M]', null],
    ['apple', 'Apple M4 Max', null],
    ['apple', 'Apple M1', null],
    ['nvidia', '', null],
  ] as const)('says nothing when unsure: %s %s', (vendor, name, vram) => { expect(bandwidthOf(vendor, name, vram)).toBeNull() })
  it('gives a memory size only when the card comes in one', () => {
    expect(ratedVram('nvidia', 'GeForce RTX 4090')).toBe(24 * GB)
    expect(ratedVram('nvidia', 'GeForce RTX 5060 Ti')).toBeNull()
  })
  it('has no contradicting rows', () => {
    const keys = CARDS.map((c) => JSON.stringify([c.vendor, c.name, Boolean(c.laptop), c.vram, c.cores]))
    expect(new Set(keys).size).toBe(keys.length)
  })
})

it.each([
  ['intel', 'Intel(R) Arc(TM) 140T GPU (16GB)', true], ['intel', 'Intel(R) UHD Graphics 770', true], ['intel', 'Intel(R) Iris(R) Xe Graphics', true],
  ['intel', 'Intel(R) Arc(TM) B580 Graphics', false], ['intel', 'Intel(R) Arc(TM) A370M Graphics', false], ['intel', 'Intel(R) Arc(TM) Pro B50 Graphics', false],
  ['amd', 'AMD Radeon(TM) Graphics', true], ['amd', 'AMD Radeon(TM) 890M', true], ['amd', 'AMD Radeon RX Vega 11 Graphics', true],
  ['amd', 'Radeon RX Vega 64', false], ['amd', 'AMD Radeon RX 7600M XT', false], ['amd', 'AMD Radeon PRO W7900', false], ['amd', 'AMD Radeon Pro 5500M', false], ['amd', 'AMD Radeon AI PRO R9700', false],
  ['nvidia', 'NVIDIA GeForce RTX 3060', false], ['other', 'Qualcomm(R) Adreno(TM) X1-85 GPU', true],
] as const)('%s %s uses the computer\'s memory: %s', (vendor, name, shared) => { expect(isShared(vendor, name)).toBe(shared) })

describe('memory of the computer', () => {
  const stick = (locator: string, bank = '', more: Partial<Module> = {}): Module => ({ locator, bank, dataWidth: 64, speed: 3200, configured: 3200, ddr5: false, ...more })
  it('counts channels, not modules', () => {
    expect(memoryLayout(['A1', 'A2', 'B1', 'B2'].map((s) => stick(`DIMM ${s[1]}`, `P0 CHANNEL ${s[0]}`)))).toEqual({ speedMTs: 3200, busBits: 128 })
    expect(memoryLayout(['ChannelA-DIMM0', 'ChannelB-DIMM0'].map((s) => stick(s)))).toEqual({ speedMTs: 3200, busBits: 128 })
    expect(memoryLayout(['Controller0-ChannelA-DIMM1', 'Controller1-ChannelA-DIMM1'].map((s) => stick(s)))).toEqual({ speedMTs: 3200, busBits: 128 })
    expect(memoryLayout(['DIMM_A2', 'DIMM_B2'].map((s) => stick(s)))).toEqual({ speedMTs: 3200, busBits: 128 })
  })
  it('takes one module as one channel', () => { expect(memoryLayout([stick('Bottom')]).busBits).toBe(64) })
  it('says nothing about the width when the slots have no channel', () => { expect(memoryLayout([stick('Slot 1'), stick('Slot 2')])).toEqual({ speedMTs: 3200, busBits: null }) })
  it('uses the real speed, the slowest, and repairs a clock given in place of transfers', () => {
    expect(memoryLayout([stick('ChannelA', '', { configured: 2133 }), stick('ChannelB')]).speedMTs).toBe(2133)
    expect(memoryLayout([stick('ChannelA', '', { configured: 1600 })]).speedMTs).toBe(3200)
  })
  it('survives missing and absurd values', () => {
    expect(memoryLayout([])).toEqual({ speedMTs: null, busBits: null })
    expect(memoryLayout([stick('ChannelA', '', { speed: null, configured: 0, dataWidth: 65535 })])).toEqual({ speedMTs: null, busBits: null })
  })
})
