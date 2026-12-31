import type { Gpu, Hardware, ModelSpec } from '@app/shared'

const gpu = (name: string, vendor: Gpu['vendor'], vramGiB: number, bandwidth: number | null, shared = false): Gpu => ({ id: name, name, vendor, vramBytes: vramGiB * 2 ** 30, shared, driver: null, bandwidth })
const pc = (ramGiB: number, gpus: Gpu[], cores = 8, more: Partial<Hardware> = {}): Hardware => ({
  scannedAt: '2026-12-25T12:00:00Z', os: 'windows', osName: 'Windows 11',
  cpu: { name: 'Test', arch: 'x64', physicalCores: cores, threads: cores * 2, performanceCores: null, features: ['avx2'] },
  memory: { totalBytes: ramGiB * 2 ** 30, freeBytes: ramGiB * 0.6 * 2 ** 30, speedMTs: 5_600, busBits: 128 },
  gpus, disks: [{ mount: 'C:', totalBytes: 1e12, freeBytes: 5e11, kind: 'nvme', removable: false }],
  power: { hasBattery: false, pluggedIn: true, batteryPercent: null }, notes: [], ...more,
})
export const LAPTOP = pc(32, [gpu('RTX 5070 Ti Laptop', 'nvidia', 12, 672e9), gpu('Arc 140T', 'intel', 0, null, true)], 16, { cpu: { name: 'Core Ultra 9 285H', arch: 'x64', physicalCores: 16, threads: 16, performanceCores: 6, features: ['avx2'] }, memory: { totalBytes: 33_752_875_008, freeBytes: 20e9, speedMTs: 7_467, busBits: 128 } })
export const OLD_PC = pc(8, [], 4, { memory: { totalBytes: 8 * 2 ** 30, freeBytes: 4e9, speedMTs: 2_666, busBits: 128 } })
export const OFFICE = pc(16, [gpu('Iris Xe', 'intel', 0, null, true)], 6)
export const AMD = pc(32, [gpu('RX 9070 XT', 'amd', 16, 645e9)])
export const BIG = pc(64, [gpu('RTX 5090', 'nvidia', 32, 1_792e9)], 16)
export const MAC = pc(24, [gpu('M4 Pro', 'apple', 0, 273e9, true)], 12, { os: 'macos', cpu: { name: 'M4 Pro', arch: 'arm64', physicalCores: 12, threads: 12, performanceCores: 8, features: ['neon'] } })

/** The first three have the shapes of real models, read from their files. The others are made up. None is a catalogue entry. */
const model = (id: string, paramsB: number, activeParamsB: number, layout: ModelSpec['layout'], kvBytesPerToken: number, more: Partial<ModelSpec> = {}): ModelSpec => ({
  id, name: id, maker: 'Test', summary: '', strengths: ['chat'], license: { name: 'Apache 2.0', url: '', commercialUse: true }, source: { repo: '', revision: '', url: '' }, quant: 'Q4',
  files: [{ name: `${id}.gguf`, url: '', bytes: layout.denseBytes + layout.expertBytes + layout.lookupBytes, sha256: '', role: 'weights' }], paramsB, activeParamsB, layout, contextMax: 262_144, kvBytesPerToken, kvFixedBytes: 0,
  efforts: ['off', 'low', 'high', 'max'], defaultEffort: 'low', pictures: false, tools: true, drafts: 'none', sampling: { thinking: { temperature: 1 }, plain: { temperature: 0.7 } }, checkedAt: '2026-12-25', ...more,
})
export const MOE35 = model('moe-35b', 35, 3, { layers: 40, expertBytes: 18_001_952_768, lookupBytes: 11_520_258_048, denseBytes: 2_514_329_888 }, 25_600, { drafts: 'built-in', kvFixedBytes: 65_863_680 })
export const DENSE12 = model('dense-12b', 12, 12, { layers: 48, expertBytes: 0, lookupBytes: 0, denseBytes: 6_716_356_800 }, 16_384, { pictures: true, kvFixedBytes: 1_006_632_960 })
export const DENSE4 = model('dense-4b', 4, 4, { layers: 32, expertBytes: 0, lookupBytes: 0, denseBytes: 2_912_109_728 }, 32_768, { pictures: true, kvFixedBytes: 52_690_944 })
export const DENSE1 = model('dense-1b', 1.2, 1.2, { layers: 24, expertBytes: 0, lookupBytes: 0, denseBytes: 0.8e9 }, 6_000)
export const DENSE27 = model('dense-27b', 27, 27, { layers: 62, expertBytes: 0, lookupBytes: 0, denseBytes: 16e9 }, 60_000)
export const CATALOG = [MOE35, DENSE27, DENSE12, DENSE4, DENSE1]
