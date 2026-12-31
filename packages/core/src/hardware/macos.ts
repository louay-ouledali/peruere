import type { Disk, Gpu, GpuVendor, Hardware, Power } from '@app/shared'
import { bandwidthOf } from './bandwidth.ts'
import { cleanName, isShared, list, memoryLayout, num, rank, str } from './common.ts'
import { run } from './run.ts'
import type { Basics } from './windows.ts'

export interface MacOutput { sysctl: string | null; profiler: string | null; vmStat: string | null; battery: string | null; version: string | null }

export async function readMac(basics: Basics): Promise<Hardware> {
  const [sysctl, profiler, vmStat, battery, version] = await Promise.all([
    run('/usr/sbin/sysctl', ['hw', 'machdep.cpu']),
    run('/usr/sbin/system_profiler', ['-json', 'SPDisplaysDataType', 'SPMemoryDataType', 'SPStorageDataType'], 20_000),
    run('/usr/bin/vm_stat', []), run('/usr/bin/pmset', ['-g', 'batt']), run('/usr/bin/sw_vers', ['-productVersion']),
  ])
  return parseMac({ sysctl, profiler, vmStat, battery, version }, basics)
}

export function parseMac(out: MacOutput, basics: Basics): Hardware {
  const notes: string[] = []
  const sys = new Map([...(out.sysctl ?? '').matchAll(/^([\w.]+)\s*[:=]\s*(.*)$/gm)].map((m) => [m[1]!, m[2]!.trim()]))
  const value = (key: string) => num(sys.get(key))
  let profile: Record<string, unknown> = {}
  try { profile = JSON.parse(out.profiler ?? '') as Record<string, unknown> } catch { notes.push('macOS did not describe the graphics chip and the disks, so they are unknown.') }

  // The chip decides, not the process: node may run translated on Apple silicon.
  const brand = sys.get('machdep.cpu.brand_string') ?? basics.cpuName
  const silicon = /^apple/i.test(brand) || value('hw.optional.arm64') === 1
  const features = (silicon
    ? [['hw.optional.neon', 'neon'], ['hw.optional.arm.FEAT_DotProd', 'dotprod'], ['hw.optional.arm.FEAT_I8MM', 'i8mm'], ['hw.optional.arm.FEAT_SME', 'sme']]
    : [['hw.optional.avx2_0', 'avx2'], ['hw.optional.avx512f', 'avx512']]).filter(([key]) => value(key!) === 1).map(([, name]) => name!)
  if (silicon && !features.includes('neon')) features.unshift('neon')

  const memoryItems = list(profile.SPMemoryDataType).flatMap((m) => (m._items ? list(m._items) : [m]))
  const layout = silicon ? { speedMTs: null, busBits: null } : memoryLayout(memoryItems.filter((m) => parseInt(str(m.dimm_size)) > 0).map((m) => ({
    locator: str(m._name), bank: '', dataWidth: 64, speed: parseInt(str(m.dimm_speed)) || null, configured: null, ddr5: false,
  })))

  const gpus = gpusFrom(profile, brand, silicon, notes)
  const cores = value('hw.physicalcpu')
  if (cores === null) notes.push('The number of processor cores could not be read, so the app counts every thread as a core.')
  if (!silicon && (!layout.speedMTs || !layout.busBits)) notes.push('The speed of the memory could not be read, so speeds without a graphics card are rougher guesses.')
  return {
    scannedAt: basics.now, os: 'macos', osName: out.version?.trim() ? `macOS ${out.version.trim()}` : basics.osName,
    cpu: {
      name: cleanName(brand) || 'Unknown processor', arch: silicon ? 'arm64' : 'x64', physicalCores: cores ?? basics.threads, threads: value('hw.logicalcpu') ?? basics.threads,
      performanceCores: (value('hw.nperflevels') ?? 1) > 1 ? value('hw.perflevel0.physicalcpu') : null, features,
    },
    memory: { totalBytes: value('hw.memsize') ?? basics.totalBytes, freeBytes: freeFrom(out.vmStat) ?? basics.freeBytes, ...layout },
    gpus, disks: disksFrom(profile), power: powerFrom(out.battery), notes,
  }
}

function gpusFrom(profile: Record<string, unknown>, brand: string, silicon: boolean, notes: string[]): Gpu[] {
  const gpus: Gpu[] = []
  for (const [i, g] of list(profile.SPDisplaysDataType).entries()) {
    const name = cleanName(str(g.sppci_model) || str(g._name))
    if (!name) continue
    const maker = `${str(g.spdisplays_vendor)} ${name}`.toLowerCase()
    const vendor: GpuVendor = /apple/.test(maker) ? 'apple' : /nvidia|10de/.test(maker) ? 'nvidia' : /amd|\bati\b|radeon|1002/.test(maker) ? 'amd' : /intel|8086/.test(maker) ? 'intel' : 'other'
    const memory = sizeOf(str(g.spdisplays_vram) || str(g._spdisplays_vram))
    const shared = vendor === 'apple' || (!memory && ('spdisplays_vram_shared' in g || '_spdisplays_vram_shared' in g || isShared(vendor, name)))
    if (!shared && memory === null) notes.push(`The memory size of ${name} could not be read.`)
    gpus.push({ id: `gpu-${i}`, name, vendor, vramBytes: shared ? 0 : memory, shared, driver: null, bandwidth: vendor === 'apple' || !shared ? bandwidthOf(vendor, name, shared ? null : memory, num(g.sppci_cores)) : null })
  }
  // An Apple chip always has its graphics part, also when the description is missing.
  if (silicon && !gpus.some((g) => g.vendor === 'apple')) gpus.push({ id: 'gpu-apple', name: cleanName(brand), vendor: 'apple', vramBytes: 0, shared: true, driver: null, bandwidth: bandwidthOf('apple', brand, null) })
  if (silicon && gpus.some((g) => g.vendor === 'apple' && g.bandwidth === null)) notes.push('The memory speed of this Apple chip is not known, so the first speeds are rough guesses until you run a test.')
  return rank(gpus)
}

function sizeOf(text: string): number | null {
  const m = /([\d.]+)\s*(MB|GB)/i.exec(text)
  return m ? Math.round(Number(m[1]) * (m[2]!.toUpperCase() === 'GB' ? 1024 ** 3 : 1024 ** 2)) : null
}

/** Pages the system can hand out at once: free ones and those it only keeps as a cache. */
function freeFrom(text: string | null): number | null {
  const page = num(/page size of (\d+)/.exec(text ?? '')?.[1])
  const pages = (name: string) => num(new RegExp(`${name}:\\s+(\\d+)`).exec(text ?? '')?.[1]) ?? 0
  const count = pages('Pages free') + pages('Pages inactive') + pages('Pages speculative')
  return page && count ? page * count : null
}

function disksFrom(profile: Record<string, unknown>): Disk[] {
  const disks: Disk[] = []
  for (const s of list(profile.SPStorageDataType)) {
    const mount = str(s.mount_point)
    const total = num(s.size_in_bytes)
    if (!mount || !total || mount.startsWith('/System/Volumes')) continue
    const drive = list(s.physical_drive)[0] ?? {}
    const protocol = str(drive.protocol)
    const medium = str(drive.medium_type).toLowerCase()
    disks.push({
      mount, totalBytes: total, freeBytes: num(s.free_space_in_bytes) ?? 0,
      kind: /apple fabric|pci|nvme/i.test(protocol) ? 'nvme' : medium === 'ssd' ? 'ssd' : medium === 'rotational' ? 'hdd' : 'unknown',
      removable: str(drive.is_internal_disk) === 'no',
    })
  }
  return disks
}

function powerFrom(text: string | null): Power {
  if (text === null) return { hasBattery: false, pluggedIn: null, batteryPercent: null }
  const percent = num(/(\d+)%/.exec(text)?.[1])
  const hasBattery = /InternalBattery/.test(text)
  return { hasBattery, pluggedIn: /'AC Power'/.test(text) ? true : /'Battery Power'/.test(text) ? false : hasBattery ? null : true, batteryPercent: hasBattery ? percent : null }
}
