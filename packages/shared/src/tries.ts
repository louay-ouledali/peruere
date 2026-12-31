import type { RanCheck } from './changes.ts'

/** The same task done twice, each time in a copy of the project of its own, so the user can take the better one. */
export interface TrySide {
  /** The chat it is done in. */
  sessionId: string
  modelId: string
  name: string
  state: 'waiting' | 'working' | 'asks' | 'done' | 'failed' | 'stopped'
  /** What is different there, and how many commits it made. */
  files: string[]
  commits: number
  /** What its checks have shown. */
  ran: RanCheck[]
  seconds?: number
  /** The last words of the model. */
  says: string
  /** The copy is no longer there. */
  gone?: true
}
export interface TwoTries {
  id: string
  /** The chat it began in. */
  sessionId: string
  text: string
  sides: TrySide[]
  /** One after the other, because this computer holds one model at a time. */
  inTurn?: true
  /** The app was closed in between, so somebody has to say that it goes on. */
  rests?: true
  /** The chat whose work was taken over. */
  taken?: string
}
export interface TriesApi {
  /** Why it can't be done here, or how many changed files are in no commit and so would not be in the copies. */
  'tries.offer': { in: { sessionId: string }; out: { problem: string } | { left: number; models: { modelId: string; name: string }[] } }
  'tries.start': { in: { sessionId: string; text: string; models: [string, string] }; out: TwoTries }
  /** Of this chat, also when it is one of the two. */
  'tries.get': { in: { sessionId: string }; out: TwoTries | null }
  'tries.go': { in: { id: string }; out: void }
  'tries.stop': { in: { id: string }; out: void }
  /** Brings the work of this one into the project. The copies stay until `tries.end`. */
  'tries.take': { in: { id: string; sessionId: string }; out: { files: number } }
  /** Deletes both copies. `sure`: what the user saw in each of them, in their order. */
  'tries.end': { in: { id: string; sure: { files: number; commits: number }[] }; out: void }
}
/** Something about the tries of this chat is different. */
export interface TriesPush { tries: { sessionId: string } }
