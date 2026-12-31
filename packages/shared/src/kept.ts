/** A small program the AI made that the user keeps: a calculator, a timer, a list. It opens on this computer only, without the internet and cut off from everything else. */
export interface KeptApp {
  id: string
  name: string
  at: string
  /** When it was opened last. */
  opened?: string
  /** The chat it was made in, while that is there. */
  sessionId?: string
}
export const KEPT_LIMITS = { most: 200, name: 80, /** Letters it may remember. */ memory: 1_000_000 } as const
export interface KeptApi {
  /** The one opened last comes first. */
  'kept.list': { in: void; out: KeptApp[] }
  /** Keeps this version of something from `made.list`. An earlier version of the same thing is replaced and keeps its name and what it remembers. */
  'kept.add': { in: { sessionId: string; id: string; version: number; name?: string }; out: KeptApp }
  'kept.open': { in: { id: string }; out: { url: string } }
  'kept.rename': { in: { id: string; name: string }; out: KeptApp }
  /** What it holds, as text. */
  'kept.data': { in: { id: string }; out: { text: string } }
  'kept.clear': { in: { id: string }; out: void }
  /** With all it remembers. */
  'kept.remove': { in: { id: string }; out: void }
}
export interface KeptPush { kept: KeptApp[] }
