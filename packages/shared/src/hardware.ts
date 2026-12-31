/** What the app knows about the computer. Filled by passive reads only: never a driver call that could wake, reclock or change a device. */
export type Os = 'windows' | 'macos' | 'linux'
export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'other'

export interface Gpu {
  id: string
  name: string
  vendor: GpuVendor
  /** Memory of its own. null when unknown. For a shared-memory chip this is 0. */
  vramBytes: number | null
  /** True when the chip uses the computer's RAM (integrated graphics, Apple silicon). */
  shared: boolean
  driver: string | null
  /** Rated memory bandwidth in bytes per second, from a table of known cards. null when the card isn't in it. */
  bandwidth: number | null
}
export interface Cpu {
  name: string
  arch: 'x64' | 'arm64'
  physicalCores: number
  threads: number
  /** Fast cores on a mixed processor. null when it isn't mixed or can't be told. */
  performanceCores: number | null
  /** Instruction sets that matter to the engines: avx2, avx512, amx, neon, sve... */
  features: string[]
}
export interface Memory {
  totalBytes: number
  freeBytes: number
  /** Megatransfers per second and total bus width in bits, when the system tells. Used to estimate the speed on RAM. */
  speedMTs: number | null
  busBits: number | null
}
export interface Disk { mount: string; totalBytes: number; freeBytes: number; kind: 'nvme' | 'ssd' | 'hdd' | 'unknown'; removable: boolean }
export interface Power { hasBattery: boolean; pluggedIn: boolean | null; batteryPercent: number | null }

export interface Hardware {
  scannedAt: string
  os: Os
  osName: string
  cpu: Cpu
  memory: Memory
  /** Best card for AI first. Empty on a computer without a usable graphics chip. */
  gpus: Gpu[]
  disks: Disk[]
  power: Power
  /** Plain sentences about what could not be read. Shown to the user, so no jargon. */
  notes: string[]
}
