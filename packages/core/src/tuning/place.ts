import type { Gpu, Hardware, InstalledModel, MemoryUse, ModelSpec, Placement, Think, Tuning } from '@app/shared'

/** The facts the tuner needs about a model, from the catalogue or read from the user's own file. */
export type Runnable = Pick<ModelSpec, 'id' | 'name' | 'layout' | 'contextMax' | 'kvBytesPerToken' | 'kvFixedBytes' | 'efforts' | 'paramsB' | 'activeParamsB' | 'drafts' | 'draft' | 'draftBytes' | 'think'>

/** The conversation is kept at 8 bits: half the room and nearly no loss. Where an engine refuses that, `service.ts` goes back to 16. */
export const DEFAULTS: Tuning = { contextTokens: 32_768, gpuLayers: 'auto', expertsInRam: 'auto', ramLimitBytes: null, kvPrecision: 'q8', drafts: true, batchTokens: 2_048, threads: 'auto', backend: 'auto', engine: 'auto' }
const KV_SIZE = { f16: 1, q8: 0.53, q4: 0.28 } as const

export interface Placed {
  placement: Placement
  memory: MemoryUse
  /** Whole layers on the card. Equal to the number of layers when everything fits. */
  gpuLayers: number
  /** Layers whose experts stay in RAM. */
  expertLayersInRam: number
  card: Gpu | null
  cardRoom: number
  ramRoom: number
}

/** The card the engine should use, or null for the processor. A small chip that shares the RAM brings nothing over the processor, except on Apple computers. */
export function usableCard(hw: Hardware, backend: Tuning['backend'] = 'auto'): Gpu | null {
  if (backend === 'cpu') return null
  return hw.gpus.find((g) => (g.shared ? g.vendor === 'apple' : (g.vramBytes ?? 0) >= 2e9)) ?? null
}

/** Room for a model, after what the system and other programs need. */
export function rooms(hw: Hardware, card: Gpu | null): { card: number; ram: number } {
  const total = hw.memory.totalBytes
  const ram = Math.max(0, Math.min(total * 0.6, total - 4e9))
  if (!card) return { card: 0, ram }
  if (card.shared) return { card: total * 0.65, ram: 0 }
  const vram = card.vramBytes ?? 0
  return { card: vram - Math.min(1.5e9, vram * 0.15), ram }
}

export function place(m: Runnable, hw: Hardware, t: Tuning): Placed {
  const card = usableCard(hw, t.backend)
  const room = rooms(hw, card)
  const ramRoom = t.ramLimitBytes ? Math.min(t.ramLimitBytes, room.ram) : room.ram
  const { denseBytes, expertBytes, lookupBytes, layers } = m.layout
  // The engine never puts the table of words on a card with memory of its own.
  const words = card && !card.shared ? m.layout.wordBytes ?? 0 : 0, read = denseBytes - words
  // A built-in draft layer remembers the conversation too: about a tenth more, read from the engine's log.
  const perToken = m.kvBytesPerToken * (t.drafts && m.drafts === 'built-in' ? 1.1 : 1)
  // What some models keep besides, whatever the length, is their own state and never gets smaller. With the others it is a window of its own, and those are large.
  const context = m.kvFixedBytes * (m.kvFixedBytes > 200e6 ? KV_SIZE[t.kvPrecision] : 1) + perToken * t.contextTokens * KV_SIZE[t.kvPrecision]
  // A separate draft file lives on the card too, with a small memory of its own.
  const draft = t.drafts && m.drafts === 'file' && m.draftBytes ? m.draftBytes + 0.1e9 : 0
  const work = 0.35e9 + (t.batchTokens / 2_048) * 0.35e9 + draft
  const base = { card, cardRoom: room.card, ramRoom }
  const none = (): Placed => ({ ...base, placement: 'none', gpuLayers: 0, expertLayersInRam: layers, memory: { modelOnCard: 0, contextOnCard: 0, workOnCard: 0, modelInRam: denseBytes + expertBytes, contextInRam: context, onDisk: lookupBytes } })

  if (card && t.gpuLayers !== 0 && words <= ramRoom) {
    if (expertBytes > 0) {
      // Mixture of experts: everything read for each word goes on the card, experts fill what is left, the rest waits in RAM or on the disk.
      const left = room.card - work - context - read
      if (left >= 0) {
        const perLayer = expertBytes / layers
        const wanted = t.expertsInRam === 'auto' ? layers : layers - t.expertsInRam
        const onCard = Math.min(expertBytes, left, wanted * perLayer)
        const rest = expertBytes - onCard
        const inRam = card.shared ? 0 : Math.min(rest, ramRoom - words)
        return {
          ...base, placement: rest < 1 ? 'card' : 'split', gpuLayers: layers, expertLayersInRam: Math.ceil(rest / perLayer),
          memory: { modelOnCard: read + onCard, contextOnCard: context, workOnCard: work, modelInRam: inRam + words, contextInRam: 0, onDisk: rest - inRam + lookupBytes },
        }
      }
    } else {
      const perLayer = (read + context) / layers
      const fits = Math.max(0, Math.min(layers, Math.floor((room.card - work) / perLayer)))
      const on = t.gpuLayers === 'auto' ? fits : Math.min(t.gpuLayers, fits)
      const share = on / layers
      const inRam = (1 - share) * (read + context) + words
      if (on > 0 && inRam <= ramRoom) {
        return {
          ...base, placement: share === 1 ? 'card' : 'split', gpuLayers: on, expertLayersInRam: 0,
          memory: { modelOnCard: read * share, contextOnCard: context * share, workOnCard: work, modelInRam: read * (1 - share) + words, contextInRam: context * (1 - share), onDisk: lookupBytes },
        }
      }
    }
  }
  // Processor only. Experts may overflow to the disk, everything else must fit in RAM.
  const needed = denseBytes + context + work
  if (needed > (card?.shared ? room.card : ramRoom)) return none()
  const limit = card?.shared ? room.card : ramRoom
  const experts = Math.min(expertBytes, limit - needed)
  return {
    ...base, card: null, placement: 'processor', gpuLayers: 0, expertLayersInRam: layers,
    memory: { modelOnCard: 0, contextOnCard: 0, workOnCard: 0, modelInRam: denseBytes + experts, contextInRam: context + work, onDisk: expertBytes - experts + lookupBytes },
  }
}

/** What a family may think at the most. Gemma says little and to the point, and Qwen4 goes round in circles when it has more room. For Qwen3.5 and what is built on it, 1,000 is the short limit that was tried. */
export const GEMMA_THINK: Think = { short: 128 }, QWEN4_THINK: Think = { high: 10_000, max: 10_000 }, QWEN35_THINK: Think = { short: 1_000 }
const thinkOf = (arch: string): Think | undefined => (/^gemma/.test(arch) ? GEMMA_THINK : /^qwen4/.test(arch) ? QWEN4_THINK : /^qwen3\.?5/.test(arch) ? QWEN35_THINK : undefined)

/** Shape of a file the user added. Unknown facts get careful guesses, so the first plan is too cautious and never too bold. */
export function shapeOf(model: Pick<InstalledModel, 'id' | 'name' | 'bytes' | 'facts'> & Partial<Pick<InstalledModel, 'files'>>): Runnable {
  const f = model.facts, helper = model.files?.find((x) => x.role === 'draft')
  const layers = f.layers ?? 32
  const layout = f.layout ?? { layers, denseBytes: model.bytes, expertBytes: 0, lookupBytes: 0 }
  const total = layout.denseBytes + layout.expertBytes
  // Lookup tables hold many values that are almost never read, so they say nothing about how capable or slow a model is.
  const paramsB = (f.paramsB ?? model.bytes / 0.6e9) * (total / (total + layout.lookupBytes))
  const activeShare = layout.expertBytes && f.expertCount ? (layout.denseBytes + layout.expertBytes * Math.min(1, 8 / f.expertCount)) / total : 1
  return { id: model.id, name: model.name, layout, contextMax: f.contextMax ?? 8_192, kvBytesPerToken: f.kvBytesPerToken ?? Math.max(20_000, paramsB * 6_000), kvFixedBytes: f.kvFixedBytes ?? 0.3e9, efforts: ['off', 'short', 'high'], ...(thinkOf(f.arch) ? { think: thinkOf(f.arch) } : {}), paramsB, activeParamsB: paramsB * activeShare, drafts: helper ? 'file' : f.drafts ? 'built-in' : 'none', ...(helper ? { draftBytes: helper.bytes } : {}) }
}
