import { readdir, readFile, realpath, statfs } from 'node:fs/promises'
import type { Cpu, Disk, Gpu, Hardware, Power } from '@app/shared'
import { bandwidthOf, ratedVram } from './bandwidth.ts'
import { cleanName, isShared, memoryLayout, NOT_FOR_AI, num, PCI_VENDORS, rank, type Module } from './common.ts'
import type { Basics } from './windows.ts'

/** The few things the reader needs from a file system, so a test can hand in a recorded one. */
export interface Files {
  read(path: string): Promise<string | null>
  list(path: string): Promise<string[]>
  real(path: string): Promise<string | null>
  space(path: string): Promise<{ total: number; free: number } | null>
}

const realFiles: Files = {
  read: (path) => readFile(path, 'utf8').catch(() => null),
  list: (path) => readdir(path).catch(() => []),
  real: (path) => realpath(path).catch(() => null),
  space: (path) => {
    // A dead network or USB mount can hang for minutes.
    const late = new Promise<null>((resolve) => { setTimeout(resolve, 1_500, null).unref() })
    return Promise.race([late, statfs(path).then((s) => ({ total: s.blocks * s.bsize, free: s.bavail * s.bsize }), () => null)])
  },
}

export async function readLinux(basics: Basics, files: Files = realFiles): Promise<Hardware> {
  const notes: string[] = []
  const line = async (path: string) => (await files.read(path))?.trim() ?? null
  const [cpu, memory, gpus, disks, power, release] = await Promise.all([
    readCpu(files, line, basics, notes), readMemory(files, basics, notes), readGpus(files, line, notes), readDisks(files, line), readPower(files, line), files.read('/etc/os-release'),
  ])
  return { scannedAt: basics.now, os: 'linux', osName: /^PRETTY_NAME="?([^"\n]+)/m.exec(release ?? '')?.[1] ?? basics.osName, cpu, memory, gpus, disks, power, notes }
}

type Line = (path: string) => Promise<string | null>

/** Is this processor in a list like "0-3,8"? */
function inRange(text: string, cpu: number): boolean {
  return text.split(',').some((part) => { const [from = NaN, to = from] = part.trim().split('-').map(Number); return cpu >= from && cpu <= to })
}

async function readCpu(files: Files, line: Line, basics: Basics, notes: string[]): Promise<Cpu> {
  const info = (await files.read('/proc/cpuinfo')) ?? ''
  const flags = new Set((/^(?:flags|Features)\s*:\s*(.*)$/m.exec(info)?.[1] ?? '').split(/\s+/))
  const features = ([['avx2', 'avx2'], ['avx512f', 'avx512'], ['avx_vnni', 'avx-vnni'], ['amx_tile', 'amx'], ['asimd', 'neon'], ['asimddp', 'dotprod'], ['i8mm', 'i8mm'], ['sve', 'sve'], ['sme', 'sme']] as const)
    .filter(([flag]) => flags.has(flag)).map(([, name]) => name)

  const cpus = (await files.list('/sys/devices/system/cpu')).flatMap((n) => { const m = /^cpu(\d+)$/.exec(n); return m ? [Number(m[1])] : [] })
  const fastRange = await line('/sys/devices/cpu_core/cpus')
  const slowRange = await line('/sys/devices/cpu_atom/cpus')
  const cores = new Map<string, { capacity: number | null; fast: boolean }>()
  await Promise.all(cpus.map(async (n) => {
    const base = `/sys/devices/system/cpu/cpu${n}`
    const [pack, core, capacity] = await Promise.all([line(`${base}/topology/physical_package_id`), line(`${base}/topology/core_id`), line(`${base}/cpu_capacity`)])
    // On ARM the same core number comes back in each cluster.
    const cluster = features.includes('neon') ? await line(`${base}/topology/cluster_id`) : ''
    if (core !== null) cores.set(`${pack}/${cluster}/${core}`, { capacity: num(capacity), fast: Boolean(fastRange && inRange(fastRange, n)) })
  }))
  let performanceCores: number | null = null
  const all = [...cores.values()]
  if (fastRange && slowRange) performanceCores = all.filter((c) => c.fast).length || null
  else if (all.length && all.every((c) => c.capacity !== null)) {
    const best = Math.max(...all.map((c) => c.capacity!))
    const fast = all.filter((c) => c.capacity! >= best * 0.95).length
    if (fast < all.length) performanceCores = fast
  }
  if (!cores.size) notes.push('The number of processor cores could not be read, so the app counts every thread as a core.')
  return {
    name: cleanName(/^model name\s*:\s*(.*)$/m.exec(info)?.[1] ?? basics.cpuName) || 'Unknown processor', arch: basics.arch === 'arm64' ? 'arm64' : 'x64',
    physicalCores: cores.size || basics.threads, threads: basics.threads, performanceCores, features,
  }
}

async function readMemory(files: Files, basics: Basics, notes: string[]): Promise<Hardware['memory']> {
  const info = (await files.read('/proc/meminfo')) ?? ''
  const kb = (key: string) => { const n = num(new RegExp(`^${key}:\\s+(\\d+) kB`, 'm').exec(info)?.[1]); return n === null ? null : n * 1024 }
  // The firmware's own table is for the administrator only. systemd leaves a readable copy here.
  const layout = memoryLayout(modulesFrom((await files.read('/run/udev/data/+dmi:id')) ?? ''))
  if (!layout.speedMTs || !layout.busBits) notes.push('Linux does not tell the speed of the memory, so speeds without a graphics card are rougher guesses.')
  return { totalBytes: kb('MemTotal') ?? basics.totalBytes, freeBytes: kb('MemAvailable') ?? basics.freeBytes, ...layout }
}

function modulesFrom(udev: string): Module[] {
  const byIndex = new Map<string, Record<string, string>>()
  for (const [, index, key, value] of udev.matchAll(/^E:MEMORY_DEVICE_(\d+)_(\w+)=(.*)$/gm)) byIndex.set(index!, { ...byIndex.get(index!), [key!]: value! })
  return [...byIndex.values()].filter((m) => m.PRESENT !== '0' && (num(m.SIZE) ?? 0) > 0).map((m) => ({
    locator: m.LOCATOR ?? '', bank: m.BANK_LOCATOR ?? '', dataWidth: num(m.DATA_WIDTH), speed: num(m.SPEED_MTS), configured: num(m.CONFIGURED_SPEED_MTS), ddr5: m.TYPE === 'DDR5',
  }))
}

async function readGpus(files: Files, line: Line, notes: string[]): Promise<Gpu[]> {
  const root = '/sys/bus/pci/devices'
  const found = await Promise.all((await files.list(root)).map(async (address) => {
    // These files are the kernel's own copies. The "config" file isn't, and would wake a sleeping card.
    const kind = await line(`${root}/${address}/class`)
    if (!kind?.startsWith('0x03')) return null
    const [vendor, device, uevent] = await Promise.all([line(`${root}/${address}/vendor`), line(`${root}/${address}/device`), files.read(`${root}/${address}/uevent`)])
    return { address, vendorId: (vendor ?? '').replace('0x', ''), deviceId: (device ?? '').replace('0x', ''), driver: /^DRIVER=(.*)$/m.exec(uevent ?? '')?.[1] ?? null }
  }))
  const cards = found.filter((c) => c !== null).filter((c) => !NOT_FOR_AI.has(c.vendorId))
  if (!cards.length) return []
  const ids = (await files.read('/usr/share/hwdata/pci.ids')) ?? (await files.read('/usr/share/misc/pci.ids')) ?? ''
  const gpus = await Promise.all(cards.map(async (c): Promise<Gpu> => {
    const vendor = PCI_VENDORS[c.vendorId] ?? 'other'
    const known = nameIn(ids, c.vendorId, c.deviceId)
    const label = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', apple: 'Apple', other: 'Unknown' }[vendor]
    const name = known ? cleanName(`${label} ${/\[([^\]]+)\]/.exec(known)?.[1] ?? known}`) : `${label} graphics chip ${c.deviceId}`
    const reported = vendor === 'amd' ? num(await line(`${root}/${c.address}/mem_info_vram_total`)) : null
    // Without a name, a big memory of its own is the only sign of a separate card.
    const shared = known ? isShared(vendor, known) : vendor === 'amd' ? reported !== null && reported < 3 * 1024 ** 3 : isShared(vendor, name)
    const rated = known ? ratedVram(vendor, known) : null
    const vramBytes = shared ? 0 : (reported ?? rated)
    if (vramBytes === null) notes.push(`Linux does not tell the memory size of ${name} without waking the card.`)
    else if (!shared && reported === null) notes.push(`The memory size of ${name} comes from its maker's specifications.`)
    if (vendor === 'nvidia' && c.driver !== 'nvidia') notes.push(`${name} runs without NVIDIA's own driver, so the fastest engine can't use it.`)
    const version = c.driver ? await line(`/sys/module/${c.driver}/version`) : null
    return { id: `pci-${c.address}`, name, vendor, vramBytes, shared, driver: version ?? c.driver, bandwidth: shared || !known ? null : bandwidthOf(vendor, known, vramBytes) }
  }))
  return rank(gpus)
}

/** pci.ids: a line per vendor, and below it a line per chip that starts with one tab. */
export function nameIn(ids: string, vendor: string, device: string): string | null {
  if (!/^[0-9a-f]{4}$/.test(vendor) || !/^[0-9a-f]{4}$/.test(device)) return null
  const start = ids.search(new RegExp(`^${vendor}  `, 'm'))
  if (start < 0) return null
  const rest = ids.slice(ids.indexOf('\n', start) + 1)
  const end = rest.search(/^[0-9a-fC]/m)
  return new RegExp(`^\\t${device}  (.*)$`, 'm').exec(end < 0 ? rest : rest.slice(0, end))?.[1]?.trim() ?? null
}

async function readDisks(files: Files, line: Line): Promise<Disk[]> {
  const disks: Disk[] = []
  const seen = new Set<string>()
  const mounts = ((await files.read('/proc/self/mounts')) ?? '').split('\n').map((l) => l.split(' '))
  for (const [device = '', escaped = ''] of mounts) {
    const mount = escaped.replace(/\\([0-7]{3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8)))
    if (!device.startsWith('/dev/') || device.startsWith('/dev/loop') || /^\/(boot|snap|efi)(\/|$)/.test(mount) || seen.has(device)) continue
    seen.add(device)
    const space = await files.space(mount)
    if (!space?.total) continue
    disks.push({ mount, totalBytes: space.total, freeBytes: space.free, ...(await driveOf(files, line, device)) })
  }
  return disks
}

async function driveOf(files: Files, line: Line, device: string): Promise<Pick<Disk, 'kind' | 'removable'>> {
  let name = ((await files.real(device)) ?? device).split('/').pop() ?? ''
  // An encrypted or joined volume sits on a real one.
  for (let i = 0; i < 4 && /^(dm-|md)/.test(name); i++) {
    const below = (await files.list(`/sys/class/block/${name}/slaves`))[0]
    if (!below) break
    name = below
  }
  const path = (await files.real(`/sys/class/block/${name}`)) ?? ''
  const parent = path.split('/').at(-2) ?? ''
  const drive = (await line(`/sys/block/${name}/queue/rotational`)) !== null ? name : parent
  const spins = await line(`/sys/block/${drive}/queue/rotational`)
  return {
    kind: drive.startsWith('nvme') ? 'nvme' : spins === '0' ? 'ssd' : spins === '1' ? 'hdd' : 'unknown',
    removable: (await line(`/sys/block/${drive}/removable`)) === '1' || /\/usb\d/.test(path),
  }
}

async function readPower(files: Files, line: Line): Promise<Power> {
  const root = '/sys/class/power_supply'
  let percent: number | null = null
  let hasBattery = false
  let online: boolean | null = null
  let status: string | null = null
  for (const name of await files.list(root)) {
    const type = await line(`${root}/${name}/type`)
    // "Device" is the battery of a mouse or a headset.
    if (type === 'Battery' && (await line(`${root}/${name}/scope`)) !== 'Device') {
      hasBattery = true
      percent ??= num(await line(`${root}/${name}/capacity`))
      status ??= await line(`${root}/${name}/status`)
    } else if (type === 'Mains' || type === 'USB') online = online || (await line(`${root}/${name}/online`)) === '1'
  }
  if (!hasBattery) return { hasBattery, pluggedIn: true, batteryPercent: null }
  return { hasBattery, pluggedIn: online ?? (status === 'Discharging' ? false : status === 'Charging' || status === 'Full' ? true : null), batteryPercent: percent }
}
