import type { Cpu, Disk, Gpu, Hardware, Power } from '@app/shared'
import { bandwidthOf } from './bandwidth.ts'
import { cleanName, isShared, list, memoryLayout, NOT_FOR_AI, num, PCI_VENDORS, rank, str } from './common.ts'
import { run } from './run.ts'
import { readWindowsCpu, type WindowsCpu } from './windows-cpu.ts'

/**
 * Registry and CIM only. The graphics part never asks the driver: the registry holds what the driver wrote at the last start.
 * No double quotes inside, because the whole script travels as one argument.
 */
const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$out = [ordered]@{ failed = @() }
function Add-Part($name, $block) { try { $out[$name] = @(& $block) } catch { $out.failed += $name } }
$class = '{4d36e968-e325-11ce-bfc1-08002be10318}'
Add-Part 'adapters' {
  Get-ChildItem ('HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\' + $class) -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match '^\\d{4}$' } | ForEach-Object {
    $k = $_
    $mem = $k.GetValue('HardwareInformation.qwMemorySize')
    if ($mem -is [byte[]] -and $mem.Length -ge 8) { $mem = [BitConverter]::ToUInt64($mem, 0) }
    $old = $k.GetValue('HardwareInformation.MemorySize')
    if ($old -is [byte[]] -and $old.Length -ge 4) { $old = [BitConverter]::ToUInt32($old, 0) }
    [ordered]@{ key = ($class + '\\' + $k.PSChildName); name = [string]$k.GetValue('DriverDesc'); driver = [string]$k.GetValue('DriverVersion'); device = [string]$k.GetValue('MatchingDeviceId'); bytes = $mem; oldBytes = $old }
  }
}
Add-Part 'present' {
  foreach ($bus in 'PCI', 'ACPI') {
    Get-ChildItem ('HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\' + $bus) -ErrorAction SilentlyContinue | ForEach-Object {
      $id = $_.PSChildName
      Get-ChildItem $_.PSPath -ErrorAction SilentlyContinue | Where-Object { $_.GetValue('ClassGUID') -eq $class } | ForEach-Object {
        [ordered]@{ id = $id; key = [string]$_.GetValue('Driver'); flags = $_.GetValue('ConfigFlags'); running = ($_.GetSubKeyNames() -contains 'Control') }
      }
    }
  }
}
Add-Part 'memory' { Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity, DataWidth, Speed, ConfiguredClockSpeed, DeviceLocator, BankLabel, SMBIOSMemoryType }
Add-Part 'volumes' { Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2 OR DriveType=3' | Select-Object DeviceID, DriveType, Size, FreeSpace }
Add-Part 'partitions' { Get-CimInstance -Namespace root/microsoft/windows/storage MSFT_Partition | Where-Object { $_.DriveLetter } | ForEach-Object { [ordered]@{ disk = $_.DiskNumber; letter = [string]$_.DriveLetter } } }
Add-Part 'drives' { Get-CimInstance -Namespace root/microsoft/windows/storage MSFT_PhysicalDisk | Select-Object DeviceId, MediaType, BusType }
Add-Part 'battery' { Get-CimInstance Win32_Battery | Select-Object BatteryStatus, EstimatedChargeRemaining }
ConvertTo-Json -InputObject $out -Depth 4 -Compress
`

/** What node itself knows, handed in so the parser can be tested on any system. */
export interface Basics { osName: string; arch: string; cpuName: string; threads: number; totalBytes: number; freeBytes: number; now: string }

export async function readWindows(basics: Basics): Promise<Hardware> {
  const shell = `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
  return parseWindows(await run(shell, ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_SCRIPT]), readWindowsCpu(), basics)
}

export function parseWindows(json: string | null, chip: WindowsCpu | null, basics: Basics): Hardware {
  const notes: string[] = []
  let raw: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(json ?? '')
    if (typeof parsed === 'object' && parsed !== null) raw = parsed as Record<string, unknown>
  } catch { /* told below */ }
  if (!Object.keys(raw).length) notes.push('Windows did not answer the questions about this computer, so the graphics card and the disks are unknown.')
  const failed = new Set(Array.isArray(raw.failed) ? raw.failed.map(str) : [])

  const cpu: Cpu = {
    name: cleanName(basics.cpuName) || 'Unknown processor', arch: basics.arch === 'arm64' ? 'arm64' : 'x64',
    physicalCores: chip?.cores || basics.threads, threads: basics.threads, performanceCores: chip?.performanceCores ?? null, features: chip?.features ?? [],
  }
  if (!chip) notes.push('The number of processor cores could not be read, so the app counts every thread as a core.')

  const layout = memoryLayout(list(raw.memory).map((m) => ({
    locator: str(m.DeviceLocator), bank: str(m.BankLabel), dataWidth: num(m.DataWidth), speed: num(m.Speed), configured: num(m.ConfiguredClockSpeed), ddr5: num(m.SMBIOSMemoryType) === 34,
  })))
  if (!layout.speedMTs || !layout.busBits) notes.push('The speed of the memory could not be read, so speeds without a graphics card are rougher guesses.')

  return {
    scannedAt: basics.now, os: 'windows', osName: basics.osName, cpu,
    memory: { totalBytes: basics.totalBytes, freeBytes: basics.freeBytes, ...layout },
    gpus: gpusFrom(raw, failed, notes), disks: disksFrom(raw, failed, notes), power: powerFrom(raw, failed), notes,
  }
}

function gpusFrom(raw: Record<string, unknown>, failed: Set<string>, notes: string[]): Gpu[] {
  const present = new Map(list(raw.present).map((p) => [str(p.key).toLowerCase(), p]))
  if (failed.has('adapters')) notes.push('The graphics card could not be read.')
  const gpus: Gpu[] = []
  for (const a of list(raw.adapters)) {
    const place = present.get(str(a.key).toLowerCase())
    // The registry also remembers cards that were taken out, and screens that exist only in software.
    if (place ? place.running !== true || ((num(place.flags) ?? 0) & 1) === 1 : !failed.has('present')) continue
    const ids = /ven_([0-9a-f]{4})&dev_([0-9a-f]{4})/i.exec(`${str(place?.id)} ${str(a.device)}`)
    const vendorId = ids?.[1]?.toLowerCase() ?? ''
    if (NOT_FOR_AI.has(vendorId) || (!ids && !place)) continue
    const name = cleanName(str(a.name)) || 'Unknown graphics chip'
    if (/basic (display|render)/i.test(name)) {
      notes.push('There is a graphics chip without its own driver. Install the driver from its maker so the app can use it.')
      continue
    }
    const vendor = PCI_VENDORS[vendorId] ?? 'other'
    const shared = isShared(vendor, str(a.name))
    const own = num(a.bytes) || oldSize(num(a.oldBytes))
    const vramBytes = shared ? 0 : own
    if (vramBytes === null) notes.push(`The memory size of ${name} could not be read.`)
    gpus.push({
      id: `gpu-${vendorId || 'x'}-${ids?.[2]?.toLowerCase() ?? 'x'}-${str(a.key).slice(-4)}`, name, vendor, vramBytes, shared,
      driver: driverName(vendor === 'nvidia', str(a.driver)), bandwidth: shared ? null : bandwidthOf(vendor, name, vramBytes),
    })
  }
  return rank(gpus)
}

/** The old field stops just under 4 GB, so a value up there says nothing. */
const oldSize = (bytes: number | null): number | null => (bytes && bytes > 0 && bytes < 4_000_000_000 ? bytes : null)

/** Windows writes NVIDIA's 621.40 as 32.0.16.2140. */
function driverName(nvidia: boolean, version: string): string | null {
  const digits = version.replaceAll('.', '')
  if (nvidia && /^\d+\.\d+\.\d+\.\d{4}$/.test(version)) return `${Number(digits.slice(-5, -2))}.${digits.slice(-2)}`
  return version || null
}

function disksFrom(raw: Record<string, unknown>, failed: Set<string>, notes: string[]): Disk[] {
  if (failed.has('volumes')) notes.push('The disks could not be read.')
  const drives = new Map(list(raw.drives).map((d) => [str(d.DeviceId), d]))
  const diskOf = new Map(list(raw.partitions).map((p) => [str(p.letter).toUpperCase(), str(p.disk)]))
  const disks: Disk[] = []
  for (const v of list(raw.volumes)) {
    const total = num(v.Size)
    const id = str(v.DeviceID)
    if (!total || !/^[a-z]:$/i.test(id)) continue
    const drive = drives.get(diskOf.get(id.slice(0, 1).toUpperCase()) ?? '?')
    const bus = num(drive?.BusType)
    const media = num(drive?.MediaType)
    disks.push({
      mount: `${id}\\`, totalBytes: total, freeBytes: num(v.FreeSpace) ?? 0,
      kind: bus === 17 ? 'nvme' : media === 4 ? 'ssd' : media === 3 ? 'hdd' : 'unknown',
      removable: num(v.DriveType) === 2 || bus === 7 || bus === 12 || bus === 13 || bus === 4,
    })
  }
  return disks
}

function powerFrom(raw: Record<string, unknown>, failed: Set<string>): Power {
  const battery = list(raw.battery)[0]
  if (!battery) return { hasBattery: false, pluggedIn: failed.has('battery') || !('battery' in raw) ? null : true, batteryPercent: null }
  const status = num(battery.BatteryStatus)
  const percent = num(battery.EstimatedChargeRemaining)
  return { hasBattery: true, pluggedIn: status === null || status === 10 ? null : ![1, 4, 5].includes(status), batteryPercent: percent === null ? null : Math.min(100, percent) }
}
