import type { FollowPoint } from './follow.ts'

/** Work held against what was asked for it, point by point. No bot and nothing followed. */
export interface AskedCheck {
  id: string
  sessionId: string
  /** The answer it belongs to. */
  messageId?: string
  points: FollowPoint[]
  looking?: true
  /** Why something could not be looked at. */
  problem?: string
  /** The model gave no clear answer about some of what was asked, so a point may be missing here. */
  unread?: true
  at: string
  /** Nobody asked for this one: the app looked by itself when the work was done. */
  itself?: true
  /** The last word about one that is not kept, because it had nothing to say. */
  gone?: true
}
export interface AskedApi {
  /** Without `files`, in work with a folder: the last order against the lines the answer changed. With `files` (full paths or `chat:<fileId>`): against these. `text` says what was asked, else what the user wrote here. */
  'asked.check': { in: { sessionId: string; messageId?: string; files?: string[]; text?: string }; out: AskedCheck }
  'asked.list': { in: { sessionId: string }; out: AskedCheck[] }
  'asked.stop': { in: { id: string }; out: void }
}
export interface AskedPush { asked: AskedCheck }
