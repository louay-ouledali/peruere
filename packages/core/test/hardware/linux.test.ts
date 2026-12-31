import { describe, expect, it } from 'vitest'
import { nameIn, readLinux, type Files } from '../../src/hardware/linux.ts'

// Written after the kernel's layout, not taken from a real computer.
const basics = { osName: 'Linux', arch: 'x64', cpuName: 'cpu', threads: 4, totalBytes: 32e9, freeBytes: 1e9, now: 'now' }
function fake(files: Record<string, string>, links: Record<string, string> = {}): Files & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    read: async (p) => { asked.push(p); return files[p] ?? null },
    list: async (p) => [...new Set(Object.keys(files).filter((f) => f.startsWith(`${p}/`)).map((f) => f.slice(p.length + 1).split('/')[0]!))],
    real: async (p) => links[p] ?? null,
    space: async (p) => (p === '/dead' ? null : { total: 1e12, free: 4e11 }),
  }
}
const pci = (address: string, vendor: string, device: string, driver: string, kind = '0x030000') => ({
  [`/sys/bus/pci/devices/${address}/class`]: `${kind}\n`, [`/sys/bus/pci/devices/${address}/vendor`]: `0x${vendor}\n`, [`/sys/bus/pci/devices/${address}/device`]: `0x${device}\n`,
  [`/sys/bus/pci/devices/${address}/uevent`]: driver ? `DRIVER=${driver}\nPCI_ID=x\n` : 'PCI_ID=x\n',
})
const core = (n: number, id: number, capacity?: number) => ({
  [`/sys/devices/system/cpu/cpu${n}/topology/core_id`]: `${id}\n`, [`/sys/devices/system/cpu/cpu${n}/topology/physical_package_id`]: '0\n',
  ...(capacity ? { [`/sys/devices/system/cpu/cpu${n}/cpu_capacity`]: `${capacity}\n` } : {}),
})
const ids = '1002  Advanced Micro Devices, Inc. [AMD/ATI]\n\t15bf  Phoenix1\n\t744c  Navi 31 [Radeon RX 7900 XT/7900 XTX/7900 GRE/7900M]\n\t\t1002 0e3b  Radeon RX 7900 XTX\n10de  NVIDIA Corporation\n\t2684  AD102 [GeForce RTX 4090]\n\t744c  Wrong vendor\n8086  Intel Corporation\n\te20b  Battlemage G21 [Arc B580]\n'
const memory = (n: number, more: Record<string, string>) => Object.entries({ PRESENT: '1', SIZE: '17179869184', DATA_WIDTH: '64', SPEED_MTS: '6000', CONFIGURED_SPEED_MTS: '6000', TYPE: 'DDR5', ...more }).map(([k, v]) => `E:MEMORY_DEVICE_${n}_${k}=${v}`).join('\n')

describe('Linux', () => {
  it('reads a desktop with cards of three makers', async () => {
    const files = fake({
      '/proc/cpuinfo': 'processor\t: 0\nmodel name\t: AMD Ryzen 9 7950X 16-Core Processor\nflags\t\t: fpu avx2 avx512f\n', '/proc/meminfo': 'MemTotal:       32000000 kB\nMemFree: 1 kB\nMemAvailable:   20000000 kB\n',
      '/etc/os-release': 'NAME="Ubuntu"\nPRETTY_NAME="Ubuntu 26.04 LTS"\n', '/usr/share/misc/pci.ids': ids, '/run/udev/data/+dmi:id': `${memory(0, { LOCATOR: 'DIMM 1', BANK_LOCATOR: 'P0 CHANNEL A' })}\n${memory(1, { LOCATOR: 'DIMM 1', BANK_LOCATOR: 'P0 CHANNEL B' })}\nE:MEMORY_DEVICE_2_PRESENT=0\n`,
      ...core(0, 0), ...core(1, 1), ...core(2, 0), ...core(3, 1),
      ...pci('0000:01:00.0', '10de', '2684', 'nvidia'), ...pci('0000:02:00.0', '1002', '744c', 'amdgpu'), ...pci('0000:03:00.0', '8086', 'e20b', 'xe', '0x038000'), ...pci('0000:04:00.0', '1a03', '2000', 'ast'), ...pci('0000:05:00.0', '10de', '22ba', 'snd', '0x040300'),
      '/sys/bus/pci/devices/0000:02:00.0/mem_info_vram_total': '25753026560\n', '/sys/module/nvidia/version': '610.10\n',
      '/proc/self/mounts': '/dev/nvme0n1p2 / ext4 rw 0 0\n/dev/nvme0n1p1 /boot/efi vfat rw 0 0\nproc /proc proc rw 0 0\n/dev/mapper/crypt /home/my\\040files ext4 rw 0 0\n/dev/sdb1 /dead ext4 rw 0 0\n/dev/loop3 /snap/x squashfs ro 0 0\n',
      '/sys/block/nvme0n1/queue/rotational': '0\n', '/sys/block/sda/queue/rotational': '1\n', '/sys/block/sda/removable': '0\n', '/sys/class/block/dm-0/slaves/sda1': '',
    }, { '/dev/mapper/crypt': '/dev/dm-0', '/sys/class/block/nvme0n1p2': '/sys/devices/pci0/nvme/nvme0/nvme0n1/nvme0n1p2', '/sys/class/block/sda1': '/sys/devices/pci0/usb2/2-1/block/sda/sda1' })
    const h = await readLinux(basics, files)
    expect(h.gpus.map((g) => [g.name, g.vramBytes, g.driver, g.bandwidth])).toEqual([
      ['NVIDIA GeForce RTX 4090', 24 * 1024 ** 3, '610.10', 1008e9], ['AMD Radeon RX 7900 XT/7900 XTX/7900 GRE/7900M', 25753026560, 'amdgpu', 960e9], ['Intel Arc B580', 12 * 1024 ** 3, 'xe', 456e9],
    ])
    expect(h.cpu).toMatchObject({ name: 'AMD Ryzen 9 7950X 16-Core Processor', physicalCores: 2, threads: 4, performanceCores: null, features: ['avx2', 'avx512'] })
    expect(h.memory).toEqual({ totalBytes: 32000000 * 1024, freeBytes: 20000000 * 1024, speedMTs: 6000, busBits: 128 })
    expect(h.osName).toBe('Ubuntu 26.04 LTS')
    expect(h.disks.map((d) => [d.mount, d.kind, d.removable])).toEqual([['/', 'nvme', false], ['/home/my files', 'hdd', true]])
    expect(h.power).toEqual({ hasBattery: false, pluggedIn: true, batteryPercent: null })
    expect(files.asked.filter((p) => p.endsWith('/config') || p.startsWith('/proc/driver'))).toEqual([])
  })
  it('sees integrated graphics as shared, and the battery of a laptop but not of a mouse', async () => {
    const h = await readLinux(basics, fake({
      '/usr/share/hwdata/pci.ids': ids, ...pci('0000:c1:00.0', '1002', '15bf', 'amdgpu'), '/sys/bus/pci/devices/0000:c1:00.0/mem_info_vram_total': '536870912',
      '/sys/class/power_supply/AC/type': 'Mains', '/sys/class/power_supply/AC/online': '0', '/sys/class/power_supply/BAT0/type': 'Battery', '/sys/class/power_supply/BAT0/capacity': '55',
      '/sys/class/power_supply/hid/type': 'Battery', '/sys/class/power_supply/hid/scope': 'Device', '/sys/class/power_supply/hid/capacity': '9',
    }))
    expect(h.gpus[0]).toMatchObject({ name: 'AMD Phoenix1', shared: true, vramBytes: 0, bandwidth: null })
    expect(h.power).toEqual({ hasBattery: true, pluggedIn: false, batteryPercent: 55 })
  })
  it('counts the fast cores of mixed processors', async () => {
    const intel = await readLinux(basics, fake({ ...core(0, 0), ...core(1, 0), ...core(2, 4), ...core(3, 5), '/sys/devices/cpu_core/cpus': '0-1\n', '/sys/devices/cpu_atom/cpus': '2-3\n' }))
    expect(intel.cpu).toMatchObject({ physicalCores: 3, performanceCores: 1 })
    const arm = await readLinux({ ...basics, arch: 'arm64' }, fake({ '/proc/cpuinfo': 'Features\t: fp asimd asimddp sve', ...core(0, 0, 1024), ...core(1, 1, 1024), ...core(2, 2, 400) }))
    expect(arm.cpu).toMatchObject({ arch: 'arm64', physicalCores: 3, performanceCores: 2, features: ['neon', 'dotprod', 'sve'] })
  })
  it('never fails on an empty system, and says what is missing', async () => {
    const h = await readLinux(basics, fake({}))
    expect(h).toMatchObject({ gpus: [], disks: [], osName: 'Linux' })
    expect(h.cpu.physicalCores).toBe(4)
    expect(h.notes.length).toBe(2)
  })
  it('names a card it has no name for, without guessing its memory', async () => {
    const h = await readLinux(basics, fake(pci('0000:01:00.0', '10de', 'ffff', 'nouveau')))
    expect(h.gpus[0]).toMatchObject({ name: 'NVIDIA graphics chip ffff', vramBytes: null, bandwidth: null })
    expect(h.notes.join()).toContain("without NVIDIA's own driver")
  })
  it('looks up a name only under its own maker', () => {
    expect(nameIn(ids, '1002', '744c')).toContain('Navi 31')
    expect(nameIn(ids, '8086', '744c')).toBeNull()
    expect(nameIn(ids, '.*', '.*')).toBeNull()
  })
})
