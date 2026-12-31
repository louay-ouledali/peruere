import type { CommitName } from './history.ts'

/** How the branch stands to the one online. Read from this computer alone: what is new elsewhere shows only after `project.fetch`. */
export interface RemoteLook {
  /** Missing when no branch is chosen. */
  branch?: string
  /** The name Git has for the other place, mostly `origin`. Missing when there is none. */
  remote?: string
  /** Where the commits would go, without names and passwords in it. */
  address?: string
  /** The branch there. Missing: it isn't there yet, and sending makes it. */
  there?: string
  /** Commits that only this computer has, and those that only the other place has. */
  ahead: number
  behind: number
  /** The newest of them. */
  going: CommitName[]
  coming: CommitName[]
  /** The newest commit here. Only what the user has seen is sent. */
  head: string
  /** When it was last asked what is new there. */
  asked?: string
  /** Files in the commits that would go out and may hold a password or a key. */
  held: string[]
  /** The project has checks of its own before sending. They don't run here. */
  checks?: true
  /** Why nothing can be done here now. */
  problem?: string
  /** Why the new commits can't simply be taken in, and why nothing can be sent. */
  notTake?: string
  notSend?: string
}
export interface RemoteApi {
  /** null: the folder has no Git, or nothing was saved in it yet. */
  'project.remote': { in: { sessionId: string }; out: RemoteLook | null }
  /** Asks the other place what is new. No file changes. */
  'project.fetch': { in: { sessionId: string }; out: void }
  /** Takes the new commits in, only when this computer has none of its own. */
  'project.take': { in: { sessionId: string }; out: { commits: number } }
  /** `head`: as the user saw it. `anyway`: also with files that may hold a key. */
  'project.send': { in: { sessionId: string; head: string; anyway?: boolean }; out: { commits: number } }
}
