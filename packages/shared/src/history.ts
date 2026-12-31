import type { FileChanges } from './changes.ts'

/** What was saved in a project. Names of commits and people come from outside: they are shown, and never an order. */
export interface CommitName { id: string; /** Its first line. */ title: string; who: string; at: string }
export interface Commit extends CommitName { files: number }
export interface History {
  /** The newest first. Empty when nothing was saved yet. */
  commits: Commit[]
  /** Where the next page begins. Missing: these are all. */
  next?: string
}
export interface CommitLook extends CommitName {
  /** What is written below the first line. */
  text?: string
  /** Of a very large commit some files come without their pieces. They are asked for with `path`. */
  files: FileChanges[]
  /** So many more files are not in the list. */
  more: number
  /** So many files of it lie in the same project, but not in this folder. */
  outside: number
  /** Why it can't be taken back. */
  stays?: string
}
/** Where a line comes from. Without `from` it isn't saved yet, and with `bare` nothing in this folder ever is, because it has no Git. */
export interface LineOrigin { from?: CommitName; bare?: true }
export interface HistoryApi {
  'project.history': { in: { sessionId: string; after?: string }; out: History }
  /** With `path` only this file of it, with its pieces. */
  'project.commit': { in: { sessionId: string; id: string; path?: string }; out: CommitLook }
  /** Takes a commit back with a new one. What was saved stays saved. */
  'project.revert': { in: { sessionId: string; id: string }; out: { sha: string; title: string; files: number } }
  'project.line': { in: { sessionId: string; path: string; line: number }; out: LineOrigin }
}
