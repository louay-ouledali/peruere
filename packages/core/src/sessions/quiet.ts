/** May the app work for itself now? One gate for all of it: small tries, checks of followed things, planned looks and what bots prepare. It only answers. It loads nothing and wakes nothing. */

/** So long nobody wrote, spoke or waited for an answer. */
export const QUIET_MS = 3 * 60_000
/** Hotter than this, and it waits. In degrees Celsius. */
export const COOL = 65
/** With less free memory than this the computer has enough to do. */
export const FREE_BYTES = 1.5 * 1024 ** 3

/** null: it isn't known. Then the answer is no, but for the power mode, which counts as normal. */
export interface QuietState {
  /** A model that is loaded on this computer. */
  model: string | null
  /** An answer or another long job is running. */
  busy: boolean
  talk: boolean
  /** Since somebody last wrote, spoke or waited for an answer. */
  quietMs: number
  plugged: boolean | null
  /** Windows saves power. */
  saving: boolean | null
  heat: number | null
  /** A card whose temperature can't be read counts as fine. Not for the small tries, which work it hard. */
  blind?: boolean
  /** The computer is short of memory. */
  short: boolean
  /** A program fills the screen. */
  full: boolean | null
  /** The user wants to be left alone. */
  quietTime: boolean
}
export type Held = 'no-model' | 'busy' | 'talk' | 'recent' | 'battery' | 'saving' | 'hot' | 'memory' | 'full' | 'quiet-time'

/** Too hot to begin anything. A temperature that isn't known counts as too hot, unless the card can't be read at all. */
export const tooHot = (s: Pick<QuietState, 'heat' | 'blind'>): boolean => (s.heat === null ? !s.blind : s.heat >= COOL)

/** Every reason on its own line. The first that holds is named. */
export function quiet(s: QuietState): 'go' | { not: Held } {
  if (!s.model) return { not: 'no-model' }
  if (s.busy) return { not: 'busy' }
  if (s.talk) return { not: 'talk' }
  if (s.quietMs < QUIET_MS) return { not: 'recent' }
  if (s.plugged !== true) return { not: 'battery' }
  if (s.saving === true) return { not: 'saving' }
  if (tooHot(s)) return { not: 'hot' }
  if (s.short) return { not: 'memory' }
  if (s.full !== false) return { not: 'full' }
  if (s.quietTime) return { not: 'quiet-time' }
  return 'go'
}
