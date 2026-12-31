import { HEART_VOICE, type VoicePack, type VoiceShopStatus } from '@app/shared'

/** What has to be fetched for a voice: files another voice already brought don't come a second time, such as the word lists of British English. */
export function newBytes(pack: VoicePack, installed: VoicePack[]): number {
  const here = new Set(installed.flatMap((p) => p.files.map((f) => f.sum.value)))
  return pack.files.reduce((n, f) => n + (here.has(f.sum.value) ? 0 : f.bytes), 0)
}
export const who = (p: VoicePack): string => [p.accent ?? p.language, p.gender].filter(Boolean).join(', ')
export const licenceOf = (p: VoicePack): string => (/apache|^mit\b|cc0/i.test(p.license.name) ? 'Free to use, also for earning money' : `Licence: ${p.license.name}`)

/** The voice the app puts first: the suggested one, as long as it is not here and not on its way. */
export function suggested(offered: VoicePack[], status: VoiceShopStatus): VoicePack | undefined {
  const has = new Set([...status.installed.map((p) => p.id), ...status.downloads.map((d) => d.pack.id)])
  return offered.find((p) => p.recommendation && !has.has(p.id))
}
export const removable = (p: VoicePack, chosen: string): boolean => p.id !== chosen && p.id !== HEART_VOICE

/** "British, woman": short, as it stands on a card. */
export const shortWho = (p: VoicePack): string => [p.accent?.split(' ')[0] ?? p.language, p.gender].filter(Boolean).join(', ')
/** Six strokes of a wave, each between 0 and 1, worked out from the id, so a voice is always recognised by its own. */
export function waveOf(id: string): number[] {
  let h = 2166136261
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  // Five heights that are clearly apart, and no two neighbours the same, so the shapes differ at a glance.
  let last = -1
  return Array.from({ length: 6 }, () => { h = Math.imul(h ^ (h >>> 15), 2246822519) ^ 0x9e3779b9; let step = (h >>> 8) % 5; if (step === last) step = (step + 2) % 5; last = step; return step / 4 })
}
