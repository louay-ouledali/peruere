export const LIVE_VALUES = ['card_heat', 'card_use', 'processor_use', 'processor_heat', 'ram', 'model_ram', 'disk', 'battery'] as const
export type LiveValue = (typeof LIVE_VALUES)[number]
/** `value` null: it can't be read now, and `why` says so in one sentence. */
export interface Reading { value: number | null; unit: 'celsius' | 'percent' | 'bytes'; of?: number; why?: string }
/** `warnAt` counts for the first value: degrees, percent, for the battery and the disk what is left, there in percent and here in GB. */
export type Live = { kind: 'values'; show: LiveValue[]; warnAt?: number } | { kind: 'countdown'; scheduleId: string; from: string; until: string }

export const LIVE_LIMITS = { values: 4, every: 2_000, slow: 30_000, reset: 5, countdown: 86_400_000, countdownName: 300 }
export interface LiveApi {
  'live.want': { in: { parts: { id: string; show: LiveValue[]; warnAt?: number; name: string }[] }; out: void }
}
export interface LivePush {
  live: { at: string; readings: Partial<Record<LiveValue, Reading>> }
}
