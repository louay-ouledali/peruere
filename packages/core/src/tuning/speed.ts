import type { Hardware, Speed, Tuning } from '@app/shared'
import type { Placed, Runnable } from './place.ts'

/**
 * A first guess of the speed, replaced by a real measurement as soon as the model has run once.
 *
 * Writing one word means reading every active weight once, so memory bandwidth decides. The factors come from
 * measurements on a laptop with an RTX 5070 Ti (672 GB/s) and LPDDR5X (119 GB/s), 24 December 2026:
 *   4B on the card: 122 tokens/s.  12B on the card: 59.  35B mixture of experts, card and RAM: 55.
 * Muse Glimmer 30B in 3 bits with its DFlash 2 draft, 27 December: 49.
 * On other computers this can be off by half, which is why the app says "estimated".
 */
const CARD_SHARE = 0.7
const RAM_SHARE = 0.55
const STEP_S = 0.002
/** With experts in RAM, each layer needs a round trip between the card and the processor. */
const TRIP_S = 0.000_12
/** Bytes per second at which weights kept in RAM reach the card while a prompt is read. */
const UPLOAD = 3.5e9
/** For a card missing from the table: slower than most, so a surprise is a good one. */
const UNKNOWN_CARD = 200e9
const DISK: Record<string, number> = { nvme: 2.5e9, ssd: 0.5e9, hdd: 0.1e9, unknown: 0.5e9 }

function ramBandwidth(hw: Hardware): number {
  const { speedMTs, busBits } = hw.memory
  if (speedMTs && busBits) return speedMTs * 1e6 * (busBits / 8)
  return hw.cpu.arch === 'arm64' ? 60e9 : 40e9
}

export function estimate(m: Runnable, hw: Hardware, t: Tuning, p: Placed): Speed {
  if (p.placement === 'none') return { read: 0, write: 0, from: 'estimated' }
  // Of the table of words only one line is read for each word, so it costs memory but no time.
  const { expertBytes, wordBytes = 0 } = m.layout, denseBytes = m.layout.denseBytes - wordBytes
  const onCardNow = p.memory.modelOnCard - (p.card?.shared ? wordBytes : 0), inRamNow = Math.max(0, p.memory.modelInRam - (p.card?.shared ? 0 : wordBytes))
  const weights = denseBytes + expertBytes
  const active = weights * Math.min(1, m.activeParamsB / m.paramsB)
  const activeExperts = expertBytes ? Math.max(active - denseBytes, active * 0.5) : 0
  const activeDense = Math.max(0, active - activeExperts)

  const cardExperts = expertBytes ? Math.max(0, onCardNow - denseBytes) / expertBytes : 0
  const ramExperts = expertBytes ? Math.min(1, Math.max(0, inRamNow - (p.placement === 'processor' ? denseBytes : 0)) / expertBytes) : 0
  const denseOnCard = denseBytes ? Math.min(1, onCardNow / denseBytes) : 0
  const onCard = activeDense * denseOnCard + activeExperts * cardExperts
  const inRam = activeDense * (1 - denseOnCard) + activeExperts * ramExperts
  const onDisk = Math.max(0, active - onCard - inRam)

  const cardSpeed = (p.card?.bandwidth ?? UNKNOWN_CARD) * CARD_SHARE
  const ramSpeed = ramBandwidth(hw) * RAM_SHARE
  const disk = Math.max(...hw.disks.map((d) => DISK[d.kind] ?? 0.5e9), 0.1e9)
  const step = onCard / cardSpeed + inRam / ramSpeed + onDisk / disk + STEP_S + (p.placement === 'split' ? (expertBytes ? m.layout.layers * TRIP_S : STEP_S) : 0)
  const draft = !t.drafts || m.drafts === 'none' ? 1 : expertBytes ? 1.2 : m.drafts === 'file' ? (m.draft?.kind === 'dflash2' ? 1.15 : 1.6) : 1.3
  const write = draft / step

  let read: number
  if (p.card) {
    const vendor = p.card.vendor === 'nvidia' ? 1 : 0.6
    const compute = (((p.card.bandwidth ?? UNKNOWN_CARD) / 1e9) * 33 * vendor) / m.activeParamsB
    const moved = inRamNow + p.memory.onDisk - m.layout.lookupBytes
    read = t.batchTokens / (t.batchTokens / compute + Math.max(0, moved) / UPLOAD)
  } else {
    const cores = hw.cpu.performanceCores ?? hw.cpu.physicalCores
    const wide = hw.cpu.features.some((f) => /^(avx512|amx|neon|sve)/.test(f)) ? 1.7 : hw.cpu.features.includes('avx2') ? 1 : 0.4
    read = (cores * 30 * wide) / m.activeParamsB / (1 + (onDisk / Math.max(active, 1)) * 10)
  }
  return { read: round(read), write: round(write), from: 'estimated' }
}
const round = (n: number): number => (n >= 100 ? Math.round(n / 10) * 10 : n >= 10 ? Math.round(n) : Math.round(n * 10) / 10)
