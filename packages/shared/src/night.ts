import type { SessionKind } from './events.ts'

/** A list of jobs the AI does one after the other while nobody is there. What needs a yes waits, and the next one begins. */
export interface NightJob {
  id: string
  text: string
  kind: SessionKind
  folder: string | null
  /** Missing: the app chooses, as for every new chat. */
  modelId?: string
  state: 'waits' | 'works' | 'needs-you' | 'done' | 'failed' | 'stopped'
  why?: string
  /** Its own chat, once it began. */
  sessionId?: string
  /** What came of it, the beginning of the answer. */
  says?: string
  began?: string
  ended?: string
}
export interface Night {
  /** Jobs begin by themselves now. */
  on: boolean
  /** Breaks between the steps while the graphics card is warm, so the fan stays quiet. */
  quiet: boolean
  /** No job begins after this moment. The one that runs is finished. */
  until?: string
  began?: string
  ended?: string
  jobs: NightJob[]
}
export const NIGHT_LIMITS = { jobs: 50, text: 20_000 } as const
export interface NightApi {
  'night.get': { in: void; out: Night }
  'night.add': { in: { text: string; kind: SessionKind; folder?: string; modelId?: string }; out: Night }
  /** `to`: its new place in the list, from 0. Only what has not begun can be changed. */
  'night.change': { in: { id: string; text?: string; to?: number }; out: Night }
  /** Takes a job off the list. Its chat stays. */
  'night.remove': { in: { id: string }; out: Night }
  'night.start': { in: { quiet: boolean; until?: string }; out: Night }
  /** Nothing new begins. With `now` the job that runs is stopped too. */
  'night.stop': { in: { now?: boolean }; out: Night }
}
export interface NightPush { night: Night }
