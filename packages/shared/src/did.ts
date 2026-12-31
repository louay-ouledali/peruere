/** What the AI did, over all chats, with a way back where there is one. */
export type DidKind = 'files' | 'account' | 'setting' | 'memory' | 'bot' | 'schedule' | 'command' | 'program'
export interface Did {
  id: string
  at: string
  sessionId: string
  title: string
  kind: DidKind
  text: string
  /** `can`: it can be taken back. `done`: it was. Else why it can't be. */
  back: 'can' | 'done' | (string & {})
}
export interface DidApi {
  /** Newest first. */
  'did.list': { in: { before?: string; most?: number; sessionId?: string }; out: Did[] }
  'did.back': { in: { id: string }; out: Did }
}
