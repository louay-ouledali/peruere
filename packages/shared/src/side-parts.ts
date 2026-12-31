import type { Live } from './live.ts'

interface SidePartFields {
  id: string
  name: string
  /** A file of this chat. */
  fileId?: string
  text?: string
  url?: string
}
/** What stands beside a chat, as the window tells it. The AI may look at it, and put things there. */
export type SidePart = SidePartFields & ({ kind: 'picture' | 'file' | 'note' | 'text' | 'link' | 'plan'; live?: never } | { kind: 'live'; live?: Live })
/** `pins`: the most the AI puts there in one answer. */
export const SIDE_LIMITS = { parts: 40, text: 4_000, name: 200, url: 2_000, pins: 5 }

export interface SideApi {
  /** Says what stands beside this chat now. The window tells it when it opens a chat, also when nothing stands there, and after every change. */
  'side.tell': { in: { sessionId: string; parts: SidePart[] }; out: void }
}
export interface SidePush {
  /** The AI puts something beside the chat. The window keeps its `id`. */
  'side.pin': { sessionId: string; part: SidePart }
  /** The AI takes away something it put there. */
  'side.unpin': { sessionId: string; id: string }
}
