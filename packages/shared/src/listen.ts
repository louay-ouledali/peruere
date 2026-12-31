import type { ChatFile } from './files.ts'

/** An answer or a report as a talk between two voices, to listen to. */
export interface Chapter { at: number; who: 'Ada' | 'Noah'; text: string }
export interface Listening {
  sessionId: string
  messageId: string
  state: 'writing' | 'speaking' | 'done' | 'failed' | 'stopped'
  /** How far it is, from 0 to 1. */
  part: number
  /** The sound, a file of the chat. */
  file?: ChatFile
  /** What is said, and at which second it begins. */
  chapters?: Chapter[]
  problem?: string
}
export interface ListenApi {
  'listen.make': { in: { sessionId: string; messageId: string }; out: Listening }
  'listen.list': { in: { sessionId: string }; out: Listening[] }
  'listen.stop': { in: { sessionId: string; messageId: string }; out: void }
}
export interface ListenPush { listen: Listening }
