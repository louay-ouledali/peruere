/** What the AI made in a chat and what can be looked at: a page, a drawing or a text, with every version of it. Nothing new is kept for this, it is read from the chat, its files and the saved states of the folder. */
export type MadeKind = 'page' | 'drawing' | 'text'
export interface MadeVersion { at: string; /** The answer it came with. */ messageId: string }
export interface Made {
  id: string
  name: string
  kind: MadeKind
  /** `answer`: stands in the chat itself. `card`: a file made for the user. `folder`: a file of the project. */
  from: 'answer' | 'card' | 'folder'
  /** The oldest first. */
  versions: MadeVersion[]
}
export interface MadeView {
  kind: MadeKind
  /** The words of this version as they are. */
  text: string
  /** Pages and drawings: the same with the line of every part in `data-line`, and what lies beside it in the folder put in. Only for a frame in which no script runs. */
  shown?: string
  /** It holds scripts, so it does more when it is tried for real. */
  runs?: true
}
export interface MadeApi {
  /** The newest first. */
  'made.list': { in: { sessionId: string }; out: Made[] }
  /** `version` counts from 0. */
  'made.get': { in: { sessionId: string; id: string; version: number }; out: MadeView }
  /** An address on this computer where this version runs with its scripts, cut off from everything else. It is gone after an hour. */
  'made.try': { in: { sessionId: string; id: string; version: number }; out: { url: string } }
}
