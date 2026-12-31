import { describe, expect, it } from 'vitest'
import { parseMac, type MacOutput } from '../../src/hardware/macos.ts'

// Written after the layout these tools print, not taken from a real Mac.
const basics = { osName: 'Darwin', arch: 'arm64', cpuName: 'Apple M4 Max', threads: 16, totalBytes: 64e9, freeBytes: 1e9, now: 'now' }
const silicon: MacOutput = {
  sysctl: 'hw.memsize: 68719476736\nhw.physicalcpu: 16\nhw.logicalcpu: 16\nhw.nperflevels: 2\nhw.perflevel0.physicalcpu: 12\nhw.perflevel1.physicalcpu: 4\nhw.optional.arm64: 1\nhw.optional.neon: 1\nhw.optional.arm.FEAT_DotProd: 1\nhw.optional.arm.FEAT_SME: 1\nmachdep.cpu.brand_string: Apple M4 Max',
  profiler: JSON.stringify({
    SPDisplaysDataType: [{ _name: 'Apple M4 Max', sppci_model: 'Apple M4 Max', sppci_cores: '40', spdisplays_vendor: 'sppci_vendor_Apple' }],
    SPMemoryDataType: [{ dimm_type: 'LPDDR5', SPMemoryDataType: '64 GB' }],
    SPStorageDataType: [
      { mount_point: '/', size_in_bytes: 994662584320, free_space_in_bytes: 5e11, physical_drive: { is_internal_disk: 'yes', medium_type: 'ssd', protocol: 'Apple Fabric' } },
      { mount_point: '/System/Volumes/Data', size_in_bytes: 994662584320, free_space_in_bytes: 5e11 },
      { mount_point: '/Volumes/Big', size_in_bytes: 2e12, free_space_in_bytes: 1e12, physical_drive: { is_internal_disk: 'no', medium_type: 'rotational', protocol: 'USB' } },
    ],
  }),
  vmStat: 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:                 100000.\nPages active: 5.\nPages inactive:             200000.\nPages speculative:           10000.\n',
  battery: "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t82%; discharging; 5:10 remaining present: true\n", version: '26.2\n',
}
describe('macOS', () => {
  it('reads Apple silicon', () => {
    const h = parseMac(silicon, basics)
    expect(h.cpu).toEqual({ name: 'Apple M4 Max', arch: 'arm64', physicalCores: 16, threads: 16, performanceCores: 12, features: ['neon', 'dotprod', 'sme'] })
    expect(h.gpus).toEqual([{ id: 'gpu-0', name: 'Apple M4 Max', vendor: 'apple', vramBytes: 0, shared: true, driver: null, bandwidth: 546e9 }])
    expect(h.memory).toMatchObject({ totalBytes: 68719476736, freeBytes: 310000 * 16384 })
    expect(h.disks.map((d) => [d.mount, d.kind, d.removable])).toEqual([['/', 'nvme', false], ['/Volumes/Big', 'hdd', true]])
    expect(h.power).toEqual({ hasBattery: true, pluggedIn: false, batteryPercent: 82 })
    expect(h.osName).toBe('macOS 26.2')
    expect(h.notes).toEqual([])
  })
  it('reads an Intel Mac with two graphics chips', () => {
    const h = parseMac({
      ...silicon, sysctl: 'hw.physicalcpu: 8\nhw.logicalcpu: 16\nhw.optional.avx2_0: 1\nhw.optional.avx512f: 0\nmachdep.cpu.brand_string: Intel(R) Core(TM) i9-9880H CPU @ 2.30GHz',
      profiler: JSON.stringify({
        SPDisplaysDataType: [
          { _name: 'kHW_IntelUHDGraphics630Item', sppci_model: 'Intel UHD Graphics 630', spdisplays_vendor: 'Intel', _spdisplays_vram_shared: '1536 MB' },
          { _name: 'kHW_AMDRadeonPro5500MItem', sppci_model: 'AMD Radeon Pro 5500M', spdisplays_vendor: 'sppci_vendor_amd', spdisplays_vram: '8 GB' },
        ],
        SPMemoryDataType: [{ _items: [{ _name: 'BANK 0/ChannelA-DIMM0', dimm_size: '16 GB', dimm_speed: '2667 MHz' }, { _name: 'BANK 2/ChannelB-DIMM0', dimm_size: '16 GB', dimm_speed: '2667 MHz' }] }],
      }),
    }, { ...basics, arch: 'x64' })
    expect(h.gpus.map((g) => [g.vendor, g.shared, g.vramBytes])).toEqual([['amd', false, 8 * 1024 ** 3], ['intel', true, 0]])
    expect(h.memory).toMatchObject({ speedMTs: 2667, busBits: 128 })
    expect(h.cpu).toMatchObject({ arch: 'x64', performanceCores: null, features: ['avx2'] })
  })
  it('never fails when the tools say nothing', () => {
    const h = parseMac({ sysctl: null, profiler: 'oops', vmStat: null, battery: null, version: null }, basics)
    expect(h.gpus).toHaveLength(1)
    expect(h.power.pluggedIn).toBeNull()
    expect(h.notes.length).toBeGreaterThan(1)
  })
})
