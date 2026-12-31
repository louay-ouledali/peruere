import type { Gpu, GpuVendor } from '@app/shared'

export const PCI_VENDORS: Record<string, GpuVendor> = { '10de': 'nvidia', '1002': 'amd', '1022': 'amd', '8086': 'intel', '106b': 'apple' }
/** Display chips of servers and virtual machines. They can't run a model. */
export const NOT_FOR_AI = new Set(['1a03', '102b', '15ad', '1b36', '1af4', '1234', '1414', '80ee', '1013', '1ab8', '5853'])

/** Does the chip live off the computer's RAM? Told from its name, because no passive source says it directly. */
export function isShared(vendor: GpuVendor, name: string): boolean {
  if (vendor === 'apple') return true
  if (vendor === 'nvidia') return /\b(tegra|orin|xavier|gb10|n1x?)\b/i.test(name)
  if (vendor === 'intel') return !/\barc\b.*\b[ab]\d{2,3}[me]?\b|\bdg[12]\b|\bdata center gpu\b|\biris xe max\b/i.test(name.replace(/\((r|tm)\)/gi, ' '))
  if (vendor === 'amd') {
    if (/vega\s*(3|6|7|8|9|10|11)\b/i.test(name)) return true
    return !/\brx\b|\bvii\b|\bvega\s*(56|64|20|frontier)|\binstinct\b|\bfirepro\b|\bpro\s*(w|wx|v|ssg|duo)\s*\d*|\bpro\s*\d{4}m?\b|\bpro\s*r\d{4}|\br9\b/i.test(name)
  }
  return true
}

/** Best card for AI first: its own memory before shared, then more memory, then faster memory. */
export function rank(gpus: Gpu[]): Gpu[] {
  return [...gpus].sort((a, b) =>
    Number(a.shared) - Number(b.shared) || (b.vramBytes ?? 0) - (a.vramBytes ?? 0) || (b.bandwidth ?? 0) - (a.bandwidth ?? 0) || a.id.localeCompare(b.id))
}

export function cleanName(name: string): string {
  return name.replace(/\((r|tm|c)\)|[®™]/gi, '').replace(/\s+/g, ' ').trim()
}

export interface Module { locator: string; bank: string; dataWidth: number | null; speed: number | null; configured: number | null; ddr5: boolean }

/** Speed and total width of the memory from what the firmware says about each module. Two modules on one channel don't make it wider. */
export function memoryLayout(modules: Module[]): { speedMTs: number | null; busBits: number | null } {
  if (!modules.length) return { speedMTs: null, busBits: null }
  const speeds = modules.map((m) => {
    const rated = m.speed ?? 0
    const now = m.configured ?? 0
    if (!now) return rated
    // Some firmware gives the clock (half the transfers) in this one field.
    return rated && Math.abs(now * 2 - rated) <= rated * 0.01 ? rated : now
  }).filter((s) => s >= 200 && s <= 40_000)
  const speedMTs = speeds.length === modules.length ? Math.min(...speeds) : null

  const width = (m: Module) => (m.ddr5 && m.dataWidth === 32 ? 64 : m.dataWidth)
  const channels = new Map<string, number>()
  for (const m of modules) {
    const bits = width(m)
    const key = channelOf(m)
    if (!bits || bits > 512 || !(key || modules.length === 1)) return { speedMTs, busBits: null }
    channels.set(key ?? '', Math.max(bits, channels.get(key ?? '') ?? 0))
  }
  return { speedMTs, busBits: [...channels.values()].reduce((a, b) => a + b, 0) }
}

function channelOf(m: Module): string | null {
  const text = `${m.bank} ${m.locator}`
  const channel = /channel\s*[-_]?\s*([a-p]|\d{1,2})(?![a-z0-9])/i.exec(text)?.[1] ?? /\bdimm[-_ ]?([a-p])\d?\b/i.exec(m.locator)?.[1]
  if (!channel) return null
  const controller = /controller\s*(\d+)/i.exec(text)?.[1] ?? ''
  const socket = /\b(?:p|cpu|node)\s*(\d+)/i.exec(text)?.[1] ?? ''
  return `${socket}/${controller}/${channel.toUpperCase()}`
}

export const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}
export const list = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v : v == null ? [] : [v]).filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
export const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
