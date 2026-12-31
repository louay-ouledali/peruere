import type { DrawModel, Hardware } from '@app/shared'

type Needs = NonNullable<DrawModel['needs']>
export interface DrawMeasure { width: number; height: number; ram: number | null; card: number | null; seconds: number }
export const FINER_STRENGTH = 0.25
export function finerSize(width: number, height: number): [number, number] {
  const scale = Math.min(1.25, 2048 / Math.max(width, height))
  const align = (n: number): number => Math.floor(n * scale / 64) * 64
  return [Math.max(width, align(width)), Math.max(height, align(height))]
}
const GIB = 1024 ** 3

/** Weight bytes plus resolution-dependent working memory. Timing before a render uses reported memory bandwidth. */
export function drawNeeds(hw: Hardware | null, disk: number, [width, height]: [number, number], measured?: DrawMeasure, steps = 24): Needs {
  const work = Math.round(1.25 * GIB + width * height * 1800)
  const estimate = disk + work, gpu = hw?.gpus[0]
  const capacity = gpu && !gpu.shared ? gpu.vramBytes : gpu?.shared ? hw?.memory.totalBytes ?? null : null
  const onCard = capacity == null ? null : estimate <= capacity
  const ram = onCard && !gpu?.shared ? Math.round(0.75 * GIB + disk * 0.25) : estimate
  const fits = !hw || !disk ? null : ram + 1.6e9 > hw.memory.totalBytes ? 'no' : onCard === true ? 'yes' : gpu && capacity == null ? null : 'slow'
  const memory = hw?.memory, ramBandwidth = memory?.speedMTs && memory.busBits ? memory.speedMTs * 1e6 * memory.busBits / 8 : null
  const bandwidth = onCard ? gpu?.bandwidth ?? (gpu?.shared ? ramBandwidth : null) : ramBandwidth
  const seconds = bandwidth && disk && fits !== 'no' ? Math.ceil(2 + disk / 1.5e9 + 16 * steps * (disk + work / 2) / bandwidth) : null
  return { disk, card: measured ? measured.card : gpu && !gpu.shared ? estimate : null,
    ram: measured ? measured.ram : disk ? ram : null, seconds: measured?.seconds ?? seconds, measured: !!measured, fits }
}
