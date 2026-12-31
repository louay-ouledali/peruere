import type { GpuVendor } from '@app/shared'

/**
 * Rated memory bandwidth of common cards, in GB/s (1 GB = 10^9 bytes), as published by their makers. Checked 2026-12-25.
 * A card whose maker's figure wasn't found has `gbs: null`: it is listed only so that a name shared by several cards isn't mistaken for another one.
 *
 * Sources
 * NV-D  nvidia.com/en-us/geforce/graphics-cards/compare (RTX 50 desktop)
 * NV-L  nvidia.com/en-us/geforce/news/rtx-50-series-graphics-cards-gpu-laptop-announcements and .../geforce/laptops/compare (RTX 50 laptop)
 * NV-B  NVIDIA RTX Blackwell architecture paper, NV-A Ada paper, NV-G Ampere GA102 paper, NV-T Turing paper (images.nvidia.com)
 * AMD   amd.com product page of each card, line "Memory Bandwidth"
 * INTEL intel.com product specifications of each card, line "Graphics Memory Bandwidth"
 * APPLE support.apple.com technical specifications of each Mac
 */
export interface Card {
  vendor: GpuVendor
  /** Lower case, without the maker's name. */
  name: string
  laptop?: boolean
  /** Memory sizes it is sold with, in GiB. */
  vram: number[]
  gbs: number | null
  /** Apple: graphics cores, when the figure depends on them. */
  cores?: number[]
}

const nvidia = (name: string, vram: number[], gbs: number | null, laptop = false): Card => ({ vendor: 'nvidia', name, vram, gbs, laptop })
const amd = (name: string, vram: number[], gbs: number | null): Card => ({ vendor: 'amd', name, vram, gbs })
const intel = (name: string, vram: number[], gbs: number): Card => ({ vendor: 'intel', name, vram, gbs })
const apple = (name: string, gbs: number, cores?: number[]): Card => ({ vendor: 'apple', name, vram: [], gbs, cores })

export const CARDS: Card[] = [
  // NV-D
  nvidia('rtx 5090', [32], 1792), nvidia('rtx 5080', [16], 960), nvidia('rtx 5070 ti', [16], 896), nvidia('rtx 5070', [12], 672),
  nvidia('rtx 5060 ti', [8, 16], 448), nvidia('rtx 5060', [8], 448), nvidia('rtx 5050', [8], 320),
  // NV-L
  nvidia('rtx 5090', [24], 896, true), nvidia('rtx 5080', [16], 896, true), nvidia('rtx 5070 ti', [12], 672, true),
  nvidia('rtx 5070', [8, 12], 384, true), nvidia('rtx 5060', [8], 384, true), nvidia('rtx 5050', [8], 384, true),
  // NV-B, NV-A
  nvidia('rtx 4090', [24], 1008), nvidia('rtx 4080', [16], 716.8), nvidia('rtx 4070 ti', [12], 504), nvidia('rtx 4070', [12], 504),
  // NV-B, NV-A, NV-G
  nvidia('rtx 3090 ti', [24], 1008), nvidia('rtx 3090', [24], 936), nvidia('rtx 3080 ti', [12], 912), nvidia('rtx 3080', [10], 760),
  nvidia('rtx 3080', [12], null), nvidia('rtx 3070 ti', [8], 608), nvidia('rtx 3070', [8], 448), nvidia('rtx a6000', [48], 768),
  // NV-T, NV-G
  nvidia('rtx 2080 ti', [11], 616), nvidia('rtx 2080 super', [8], 496), nvidia('rtx 2080', [8], 448), nvidia('rtx 2070 super', [8], 448), nvidia('rtx 2070', [8], 448),
  nvidia('gtx 1080 ti', [11], 484), nvidia('gtx 1070', [8], 256),
  // AMD
  amd('rx 9070 xt', [16], 640), amd('rx 9070 gre', [12], 432), amd('rx 9070', [16], 640), amd('rx 9060 xt', [8, 16], 320), amd('rx 9060', [8], 288),
  amd('rx 7900 xtx', [24], 960), amd('rx 7900 xt', [20], 800), amd('rx 7900 gre', [16], 576), amd('rx 7900m', [16], null),
  amd('rx 7800 xt', [16], 624), amd('rx 7700 xt', [12], 432), amd('rx 7600 xt', [16], 288), amd('rx 7600', [8], 288),
  amd('rx 6950 xt', [16], 576), amd('rx 6900 xt', [16], 512), amd('rx 6800 xt', [16], 512), amd('rx 6800', [16], 512),
  amd('rx 6750 xt', [12], 432), amd('rx 6700 xt', [12], 384), amd('rx 6650 xt', [8], 280), amd('rx 6600 xt', [8], 256), amd('rx 6600', [8], 224),
  // INTEL
  intel('arc b580', [12], 456), intel('arc b570', [10], 380), intel('arc a770', [16], 560), intel('arc a770', [8], 512),
  intel('arc a750', [8], 512), intel('arc a580', [8], 512), intel('arc a380', [6], 186),
  // APPLE (the plain M1 has no published figure)
  apple('m1 pro', 200), apple('m1 max', 400), apple('m1 ultra', 800), apple('m2', 100), apple('m2 pro', 200), apple('m2 max', 400), apple('m2 ultra', 800),
  apple('m3', 100), apple('m3 pro', 150), apple('m3 max', 300, [30]), apple('m3 max', 400, [40]), apple('m3 ultra', 819),
  apple('m4', 120), apple('m4 pro', 273), apple('m4 max', 410, [32]), apple('m4 max', 546, [40]),
  apple('m5', 153), apple('m5 pro', 307), apple('m5 max', 460, [32]), apple('m5 max', 614, [40]),
]

const GIB = 1024 ** 3

/** Every card a system name can mean. Linux names a chip, and one chip is often sold as several cards: "Navi 31 [Radeon RX 7900 XT/7900 XTX]". */
export function namesIn(raw: string): { names: string[]; laptop: boolean } {
  const inner = /\[([^\]]+)\]/.exec(raw)?.[1] ?? raw
  const laptop = /\b(laptop|mobile|max-q)\b/i.test(inner)
  const clean = inner.toLowerCase()
    .replace(/\((r|tm|c)\)|[®™]/g, ' ')
    .replace(/\b(nvidia|geforce|amd|ati|radeon|intel|apple|laptop|mobile|max-q|gpu|graphics|lite hash rate|\d+ ?gb)\b/g, ' ')
  let family = ''
  const names: string[] = []
  for (const part of clean.split('/')) {
    let name = part.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim()
    if (!name) continue
    const prefix = /^(rtx|gtx|rx|arc)\b/.exec(name)?.[1]
    if (prefix) family = prefix
    else if (family) name = `${family} ${name}`
    names.push(name.replace(/(\d{4})(xtx|xt|ti|gre)\b/, '$1 $2'))
  }
  return { names, laptop }
}

/** The table's rows that fit a name and, when it is known, the memory size. null when one possible card isn't in the table. */
function findCards(vendor: GpuVendor, raw: string, vramBytes: number | null, cores: number | null = null): Card[] | null {
  const { names, laptop } = namesIn(raw)
  const found: Card[] = []
  for (const name of names) {
    const rows = CARDS.filter((c) => c.vendor === vendor && c.name === name && (vendor !== 'nvidia' || Boolean(c.laptop) === laptop))
    if (!rows.length) return null
    found.push(...rows)
  }
  const bySize = found.filter((c) => vramBytes === null || !c.vram.length || c.vram.some((g) => Math.abs(g * GIB - vramBytes) <= g * GIB * 0.07))
  const byCores = bySize.filter((c) => cores === null || !c.cores || c.cores.includes(cores))
  return byCores.length ? byCores : null
}

/** Bytes per second, or null when the card is unknown or the name leaves a doubt. */
export function bandwidthOf(vendor: GpuVendor, raw: string, vramBytes: number | null, cores: number | null = null): number | null {
  const rates = new Set(findCards(vendor, raw, vramBytes, cores)?.map((c) => c.gbs) ?? [])
  const [only] = rates
  return rates.size === 1 && only != null ? Math.round(only * 1e9) : null
}

/** The memory a card is always sold with. null when it comes in several sizes or isn't in the table. */
export function ratedVram(vendor: GpuVendor, raw: string): number | null {
  const sizes = new Set(findCards(vendor, raw, null)?.flatMap((c) => c.vram) ?? [])
  const [only] = sizes
  return sizes.size === 1 && only !== undefined ? only * GIB : null
}
