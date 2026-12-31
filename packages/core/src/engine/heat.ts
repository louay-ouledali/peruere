import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Gpu } from '@app/shared'

/** Reads one temperature. It never changes a setting of the card: no clocks, no power, no fans. */
export interface Thermometer {
  /** In degrees Celsius, or null when it can't be read right now. */
  read(): Promise<number | null>
  /** How busy the card is, of 100. Missing where nobody can say. */
  use?(): Promise<number | null>
  limit: number
  /** Whether the card named the limit itself. */
  from: 'card' | 'default'
  close(): void
}

/**
 * Used when a card doesn't say at which temperature it slows itself down. NVIDIA gives 88 °C as the highest temperature
 * of the RTX 5070 Ti and 85 °C for the RTX 5070 (nvidia.com, read on 25 December 2026).
 */
const DEFAULT_LIMIT = 88
/** How long the card may stay above the limit. */
const TOO_LONG_MS = 90_000
/** Longer without a reading, and nobody knows what happened in between. */
const BLIND_MS = 15_000

/** A limit outside this range is a misreading. */
const sane = (t: number | null): t is number => t !== null && t >= 70 && t <= 110

/** Decides when it was too hot for too long. One reading at or below the limit starts the time again. */
export class HeatWatch {
  #limit: number
  #now: () => number
  #since: number | null = null
  #last: number
  constructor(limit: number, now: () => number = () => performance.now()) { this.#limit = limit; this.#now = now; this.#last = now() }
  see(degrees: number | null): { watched: boolean; hot: boolean; stop: boolean } {
    const now = this.#now()
    const blind = now - this.#last > BLIND_MS
    if (blind) this.#since = null
    if (degrees === null) return { watched: !blind, hot: this.#since !== null, stop: false }
    this.#last = now
    if (degrees > this.#limit) this.#since ??= now
    else this.#since = null
    return { watched: true, hot: this.#since !== null, stop: this.#since !== null && now - this.#since >= TOO_LONG_MS }
  }
}

/** A thermometer for this card, or null when this computer offers none that can be read without a tool of the maker. */
export async function heatOf(card: Gpu): Promise<Thermometer | null> {
  if (card.vendor === 'nvidia') return nvidia(card.name)
  if (card.vendor === 'amd' && process.platform === 'linux') return linuxFiles('/sys/class/drm', '0x1002')
  return null
}

/** Asks the library that comes with NVIDIA's driver, without starting another program. */
async function nvidia(name: string): Promise<Thermometer | null> {
  const file = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'nvml.dll') : process.platform === 'linux' ? 'libnvidia-ml.so.1' : null
  if (!file) return null
  try {
    const koffi = (await import('koffi')).default
    const lib = koffi.load(file)
    // Asked in the background: a driver in trouble may take long to answer, and the app must not wait with it.
    const bind = (signature: string) => { const f = lib.func(signature); return (...args: unknown[]): Promise<number> => new Promise((ok, no) => f.async(...args, (e: unknown, r: number) => (e ? no(e as Error) : ok(r)))) }
    const init = bind('int nvmlInit_v2()'), shutdown = bind('int nvmlShutdown()')
    const count = bind('int nvmlDeviceGetCount_v2(_Out_ uint32* n)'), byIndex = bind('int nvmlDeviceGetHandleByIndex_v2(uint32 i, _Out_ void** device)')
    const nameOf = bind('int nvmlDeviceGetName(void* device, _Out_ uint8* name, uint32 size)')
    const temperature = bind('int nvmlDeviceGetTemperature(void* device, int sensor, _Out_ uint32* degrees)')
    const load = bind('int nvmlDeviceGetUtilizationRates(void* device, _Out_ uint32* both)')
    const threshold = bind('int nvmlDeviceGetTemperatureThreshold(void* device, int kind, _Out_ uint32* degrees)')
    if (await init()) return null
    const close = (): void => { void shutdown().catch(() => {}) }
    const n = [0]
    if (await count(n)) { close(); return null }
    let device: unknown = null
    for (let i = 0; i < n[0]! && i < 16; i++) {
      const at: unknown[] = [null]
      if (await byIndex(i, at)) continue
      const text = Buffer.alloc(96)
      const same = !(await nameOf(at[0], text, 96)) && text.toString('utf8', 0, Math.max(0, text.indexOf(0))) === name
      if (same || device === null) device = at[0]
      if (same) break
    }
    if (device === null) { close(); return null }
    const number = async (ask: (out: number[]) => Promise<number>): Promise<number | null> => { const out = [0]; return (await ask(out)) ? null : out[0]! }
    const read = (): Promise<number | null> => number((out) => temperature(device, 0, out))
    const slows = await number((out) => threshold(device, 1, out)).catch(() => null) // 1: where the card slows itself down
    if ((await read()) === null) { close(); return null }
    const use = async (): Promise<number | null> => { const both = [0, 0]; return (await load(device, both)) ? null : both[0]! }
    return { read, use, close, ...(sane(slows) ? { limit: slows, from: 'card' as const } : { limit: DEFAULT_LIMIT, from: 'default' as const }) }
  } catch { return null }
}

/** Linux offers the temperature of AMD cards as a small text file, in thousandths of a degree. */
export async function linuxFiles(root: string, vendor: string): Promise<Thermometer | null> {
  const value = async (file: string): Promise<number | null> => { const n = Number.parseInt(await readFile(file, 'utf8').catch(() => ''), 10); return Number.isFinite(n) ? n / 1_000 : null }
  for (const card of (await readdir(root).catch(() => [] as string[])).filter((c) => /^card\d+$/.test(c)).sort()) {
    const device = join(root, card, 'device')
    if ((await readFile(join(device, 'vendor'), 'utf8').catch(() => '')).trim() !== vendor) continue
    for (const h of await readdir(join(device, 'hwmon')).catch(() => [] as string[])) {
      const at = join(device, 'hwmon', h)
      if ((await value(join(at, 'temp1_input'))) === null) continue
      const slows = await value(join(at, 'temp1_crit'))
      return { read: () => value(join(at, 'temp1_input')), close: () => {}, ...(sane(slows) ? { limit: slows, from: 'card' as const } : { limit: DEFAULT_LIMIT, from: 'default' as const }) }
    }
  }
  return null
}
