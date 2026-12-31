import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readHardware } from '../../src/hardware/index.ts'
import { parseWindows, type Basics } from '../../src/hardware/windows.ts'
import { parseCores } from '../../src/hardware/windows-cpu.ts'

const basics: Basics = { osName: 'Windows 11 Home', arch: 'x64', cpuName: 'Intel(R) Core(TM) Ultra 9 285H', threads: 16, totalBytes: 32e9, freeBytes: 12e9, now: '2026-12-25T00:00:00Z' }
const chip = { cores: 16, performanceCores: 6, features: ['avx2'] }
const recorded = readFileSync(new URL('./recorded/windows-laptop-nvidia-intel.json', import.meta.url), 'utf8')
const CLASS = '{4d36e968-e325-11ce-bfc1-08002be10318}'
const adapter = (n: number, name: string, device: string, more = {}) => ({ key: `${CLASS}\\000${n}`, name, driver: '31.0.1.2', device, bytes: null, oldBytes: null, ...more })
const place = (n: number, id: string, more = {}) => ({ id, key: `${CLASS}\\000${n}`, flags: 0, running: true, ...more })
const parse = (raw: object) => parseWindows(JSON.stringify({ failed: [], ...raw }), chip, basics)

describe('Windows', () => {
  it('reads a recorded laptop with two graphics chips', () => {
    const h = parseWindows(recorded, chip, basics)
    expect(h.gpus.map((g) => [g.name, g.vendor, g.shared, g.vramBytes, g.driver, g.bandwidth])).toEqual([
      ['NVIDIA GeForce RTX 5070 Ti Laptop GPU', 'nvidia', false, 12820938752, '621.40', 672e9],
      ['Intel Arc 140T GPU (16GB)', 'intel', true, 0, '32.0.101.9150', null],
    ])
    expect(h.memory).toMatchObject({ speedMTs: 7467, busBits: 128 })
    expect(h.disks[0]).toMatchObject({ mount: 'C:\\', kind: 'nvme', removable: false })
    expect(h.power.hasBattery).toBe(true)
    expect(h.notes).toEqual([])
  })
  it('puts the bigger of several cards first and leaves out one that was removed, switched off or virtual', () => {
    const h = parse({
      adapters: [
        adapter(0, 'NVIDIA GeForce RTX 5060 Ti', 'pci\\ven_10de&dev_2d04', { bytes: 8 * 1024 ** 3 }), adapter(1, 'AMD Radeon RX 7900 XTX', 'pci\\ven_1002&dev_744c', { bytes: 24 * 1024 ** 3 }),
        adapter(2, 'NVIDIA GeForce GTX 970', 'pci\\ven_10de&dev_13c2', { bytes: 4 * 1024 ** 3 }), adapter(3, 'Some Remote Display', 'root\\remote'),
        adapter(4, 'NVIDIA GeForce RTX 5050', 'pci\\ven_10de&dev_2d83', { bytes: 8 * 1024 ** 3 }), adapter(5, 'ASPEED Graphics Family', 'pci\\ven_1a03&dev_2000'),
      ],
      present: [place(0, 'VEN_10DE&DEV_2D04'), place(1, 'VEN_1002&DEV_744C'), place(2, 'VEN_10DE&DEV_13C2', { running: false }), place(4, 'VEN_10DE&DEV_2D83', { flags: 1 }), place(5, 'VEN_1A03&DEV_2000')],
    })
    expect(h.gpus.map((g) => g.name)).toEqual(['AMD Radeon RX 7900 XTX', 'NVIDIA GeForce RTX 5060 Ti'])
    expect(h.gpus.map((g) => g.bandwidth)).toEqual([960e9, 448e9])
  })
  it('does not trust the old memory field near its 4 GB ceiling', () => {
    const one = (oldBytes: number) => parse({ adapters: [adapter(0, 'NVIDIA GeForce GTX 1050', 'pci\\ven_10de&dev_1c81', { oldBytes })], present: [place(0, 'VEN_10DE&DEV_1C81')] })
    expect(one(2 * 1024 ** 3).gpus[0]!.vramBytes).toBe(2 * 1024 ** 3)
    expect(one(4293918720).gpus[0]!.vramBytes).toBeNull()
    expect(one(4293918720).notes.join()).toContain('memory size of NVIDIA GeForce GTX 1050')
  })
  it('finds a chip that is not on the PCI bus, as on ARM', () => {
    const h = parse({ adapters: [adapter(0, 'Qualcomm(R) Adreno(TM) X1-85 GPU', 'ACPI\\QCOM0C36')], present: [place(0, 'QCOM0C36')] })
    expect(h.gpus[0]).toMatchObject({ vendor: 'other', shared: true, vramBytes: 0 })
  })
  it('explains a card without its driver', () => {
    const h = parse({ adapters: [adapter(0, 'Microsoft Basic Display Adapter', 'pci\\cc_0300')], present: [place(0, 'VEN_10DE&DEV_2D04')] })
    expect(h.gpus).toEqual([])
    expect(h.notes.join()).toContain('without its own driver')
  })
  it('works with the processor only, on a desktop', () => {
    const h = parse({ adapters: [], present: [], battery: [] })
    expect(h.gpus).toEqual([])
    expect(h.power).toEqual({ hasBattery: false, pluggedIn: true, batteryPercent: null })
  })
  it('tells a USB drive from a built-in hard disk', () => {
    const h = parse({
      volumes: [{ DeviceID: 'D:', DriveType: 3, Size: 100, FreeSpace: 5 }, { DeviceID: 'E:', DriveType: 3, Size: 100, FreeSpace: 5 }, { DeviceID: 'F:', DriveType: 2, Size: null, FreeSpace: null }],
      partitions: [{ disk: 1, letter: 'D' }, { disk: 2, letter: 'E' }], drives: [{ DeviceId: '1', MediaType: 4, BusType: 7 }, { DeviceId: '2', MediaType: 3, BusType: 11 }],
    })
    expect(h.disks.map((d) => [d.mount, d.kind, d.removable])).toEqual([['D:\\', 'ssd', true], ['E:\\', 'hdd', false]])
  })
  it.each([null, '', 'Access denied', '[]', '{"failed":["adapters","volumes","battery"]}', '{"adapters":[null,5,"x"],"volumes":{"Size":"abc"}}'])('never fails, and says what is missing: %s', (out) => {
    const h = parseWindows(out, null, basics)
    expect(h.gpus).toEqual([])
    expect(h.cpu.physicalCores).toBe(16)
    expect(h.notes.length).toBeGreaterThan(0)
  })
  it('counts cores and stops at a damaged record', () => {
    const core = (cls: number, size = 48) => { const b = Buffer.alloc(48); b.writeUInt32LE(size, 4); b[9] = cls; return b }
    expect(parseCores(Buffer.concat([core(1), core(1), core(0)]))).toEqual({ cores: 3, performanceCores: 2 })
    expect(parseCores(Buffer.concat([core(0), core(0)]))).toEqual({ cores: 2, performanceCores: null })
    expect(parseCores(Buffer.concat([core(0), core(0, 0)]))).toEqual({ cores: 1, performanceCores: null })
    expect(parseCores(Buffer.alloc(3))).toEqual({ cores: 0, performanceCores: null })
  })
})

it('reads this very computer, keeps the answer and hands out copies', async () => {
  const first = await readHardware()
  expect(first.memory.totalBytes).toBeGreaterThan(0)
  expect(first.cpu.physicalCores).toBeGreaterThan(0)
  first.gpus.length = 0
  first.notes.push('changed by the caller')
  const second = await readHardware()
  expect(second.scannedAt).toBe(first.scannedAt)
  expect(second.notes).not.toContain('changed by the caller')
})
