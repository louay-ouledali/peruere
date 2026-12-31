import { describe, expect, it } from 'vitest'
import type { Gpu, Hardware, Os } from '@app/shared'
import { engineBuilds, pickEngine } from '../../src/store/engines.ts'

const gpu = (vendor: Gpu['vendor'], name: string, driver: string | null = null): Gpu => ({ id: name, name, vendor, vramBytes: 8e9, shared: false, driver, bandwidth: null })
const pc = (os: Os, gpus: Gpu[] = [], arch: 'x64' | 'arm64' = 'x64'): Hardware => ({
  scannedAt: '', os, osName: '', cpu: { name: '', arch, physicalCores: 4, threads: 8, performanceCores: null, features: [] }, memory: { totalBytes: 16e9, freeBytes: 8e9, speedMTs: null, busBits: null },
  gpus, disks: [], power: { hasBattery: false, pluggedIn: true, batteryPercent: null }, notes: [],
})
const pick = (hw: Hardware) => pickEngine(hw, engineBuilds())?.id.replace('llama.cpp-b13689-', '') ?? null

describe('engine builds', () => {
  it('lists every build with a complete, official and unique description', () => {
    const builds = engineBuilds()
    expect(new Set(builds.map((b) => b.id)).size).toBe(builds.length)
    for (const f of builds.flatMap((b) => b.files)) {
      expect(f.url).toBe(`https://github.com/ggml-org/llama.cpp/releases/download/b13689/${f.name}`)
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(f.bytes).toBeGreaterThan(1e6)
    }
    for (const b of builds) {
      expect(b.files).toHaveLength(b.backend === 'cuda' ? 2 : 1)
      expect(b.files[0]!.name).toContain(b.arch)
      expect(b.files[0]!.name).toContain({ windows: '-win-', linux: '-ubuntu-', macos: '-macos-' }[b.os])
    }
  })
  it('has a build without a card for every supported system', () => {
    expect([pick(pc('windows')), pick(pc('windows', [], 'arm64')), pick(pc('linux')), pick(pc('linux', [], 'arm64')), pick(pc('macos', [], 'arm64'))]).toEqual(['win-cpu-x64', 'win-cpu-arm64', 'linux-cpu-x64', 'linux-cpu-arm64', 'macos-arm64'])
  })
  it.each<[string, Os, string, string | null, string]>([
    ['new card, new driver', 'windows', 'NVIDIA GeForce RTX 5070 Ti Laptop GPU', '621.40', 'win-cuda-13.5-x64'],
    ['RTX 30, driver 580', 'windows', 'NVIDIA GeForce RTX 3060', '581.10', 'win-cuda-13.5-x64'],
    ['RTX 20 needs driver 620 for CUDA 13.5', 'windows', 'NVIDIA GeForce RTX 2070', '591.10', 'win-cuda-12.4-x64'],
    ['RTX 20 with driver 620', 'linux', 'NVIDIA GeForce RTX 2070', '620.10.01', 'linux-cuda-13.5-x64'],
    ['GTX 10 never gets CUDA 13', 'windows', 'NVIDIA GeForce GTX 1080 Ti', '621.40', 'win-cuda-12.4-x64'],
    ['RTX 40, older driver', 'windows', 'NVIDIA GeForce RTX 4070', '560.94', 'win-cuda-12.4-x64'],
    ['RTX 50, older driver', 'windows', 'NVIDIA GeForce RTX 5080', '572.16', 'win-vulkan-x64'],
    ['RTX 50, older driver on Linux', 'linux', 'NVIDIA GeForce RTX 5080', '570.86', 'linux-cuda-12.8-x64'],
    ['very old driver', 'windows', 'NVIDIA GeForce RTX 3060', '472.12', 'win-vulkan-x64'],
    ['unknown driver', 'windows', 'NVIDIA GeForce RTX 3060', null, 'win-vulkan-x64'],
    ['open driver', 'linux', 'NVIDIA GeForce RTX 3060', 'nouveau', 'linux-vulkan-x64'],
  ])('NVIDIA: %s', (_, os, name, driver, expected) => { expect(pick(pc(os, [gpu('nvidia', name, driver)]))).toBe(expected) })
  it('gives AMD and Intel cards Vulkan, and follows the best card when there are several', () => {
    expect(pick(pc('windows', [gpu('amd', 'AMD Radeon RX 7900 XTX')]))).toBe('win-vulkan-x64')
    expect(pick(pc('linux', [gpu('intel', 'Intel Arc B580')], 'arm64'))).toBe('linux-vulkan-arm64')
    expect(pick(pc('windows', [gpu('amd', 'AMD Radeon RX 7900 XTX'), gpu('nvidia', 'NVIDIA GeForce RTX 3060', '621.40')]))).toBe('win-vulkan-x64')
  })
  it('falls back to the processor for an unknown chip or when the better build is missing', () => {
    expect(pick(pc('windows', [gpu('other', 'Adreno')], 'arm64'))).toBe('win-cpu-arm64')
    expect(pickEngine(pc('windows', [gpu('nvidia', 'NVIDIA GeForce RTX 3060', '621.40')]), engineBuilds().filter((b) => b.backend === 'cpu'))?.backend).toBe('cpu')
  })
  it('only picks llama.cpp builds', () => {
    const hw = pc('windows')
    const llama = engineBuilds().find((b) => b.os === 'windows' && b.arch === 'x64' && b.backend === 'cpu')!
    const other = { ...llama, id: 'ik-cpu', engine: 'ik_llama.cpp' as const }
    expect(pickEngine(hw, [other, llama])).toBe(llama)
    expect(pickEngine(hw, [other])).toBeNull()
  })
  it('says there is none for a Mac with an Intel chip', () => {
    expect(pick(pc('macos', [gpu('amd', 'AMD Radeon Pro 5500M')]))).toBeNull()
    expect(pickEngine(pc('linux'), [])).toBeNull()
  })
})
