import type { EngineBackend, EngineRace, Fit, GpuVendor, Hardware, InstalledEngine } from '@app/shared'

export const UNTESTED = 'Not tested here yet.'
export const BRING_ENGINE = 'Bring your own copy of ik_llama.cpp. It has no official builds.'
const VENDORS: Record<EngineBackend, GpuVendor[]> = { cpu: [], cuda: ['nvidia'], metal: ['apple'], rocm: ['amd'], sycl: ['intel'], vulkan: ['nvidia', 'amd', 'intel'] }
const CARD_NAME: Partial<Record<GpuVendor, string>> = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', apple: 'Apple' }

export function modelUse(placement?: Fit['placement'], race?: EngineRace): string {
  if (race) return `In a test on this computer, this model wrote at ${Math.round(race.usual.write * 10) / 10} tokens per second with llama.cpp and ${Math.round(race.other.write * 10) / 10} with ik_llama.cpp.`
  if (placement === 'card') return 'The memory estimate puts this model on your graphics card.'
  if (placement === 'split') return 'The memory estimate puts part of this model on your graphics card and part in system memory.'
  if (placement === 'processor') return 'The memory estimate puts this model in system memory.'
  if (placement === 'none') return 'The memory estimate says this model needs more memory than is available.'
  return UNTESTED
}

export function engineUse(engine: Pick<InstalledEngine, 'backend'>, hardware: Hardware, model?: { name: string; write: number }): string {
  if (model) return `In a test on this computer, this engine wrote at ${Math.round(model.write * 10) / 10} tokens per second with ${model.name}.`
  if (engine.backend === 'cpu') return 'Made for your processor.'
  if (engine.backend === 'vulkan') return 'Made for any graphics card.'
  const card = hardware.gpus.find((g) => VENDORS[engine.backend]?.includes(g.vendor))
  const name = card && CARD_NAME[card.vendor]
  return name ? `Made for your ${name} ${card.vendor === 'apple' ? 'computer' : 'card'}.` : UNTESTED
}
