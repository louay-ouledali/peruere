/** What the user writes while the AI still works. It gets there with the next step of the answer, or as the next message when the answer ends before. */
export interface MoreWords {
  id: string
  text: string
  at: string
  /** The answer was stopped, failed, or the app was closed. It goes nowhere until the user says so. */
  held?: true
}
export const MORE_LIMITS = { waiting: 20, letters: 100_000 } as const
export interface MoreApi {
  'more.get': { in: { sessionId: string }; out: MoreWords[] }
  /** When nothing is being answered any more it is sent as a message at once. */
  'more.add': { in: { sessionId: string; text: string }; out: MoreWords[] }
  /** Takes it back, for the message field. */
  'more.take': { in: { sessionId: string; id: string }; out: { text: string } }
  /** Sends everything that waits as one message. */
  'more.send': { in: { sessionId: string }; out: void }
}
export interface MorePush { more: { sessionId: string; words: MoreWords[] } }
