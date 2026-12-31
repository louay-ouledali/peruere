import type { FileChange, Terminal } from '@app/shared'

/** Real terminals for the user. Lives in `terminal/`. */
export interface Terminals {
  list(): Terminal[]
  open(input: { folder: string; columns: number; rows: number }): Promise<Terminal>
  write(id: string, data: string): void
  resize(id: string, columns: number, rows: number): void
  /** The last output, at most about 200,000 characters, cut so that no colour code is broken. */
  read(id: string): string
  close(id: string): void
  onOutput(listener: (o: { id: string; data: string }) => void): void
  onChange(listener: (all: Terminal[]) => void): void
  /** Ends every terminal and what runs in it, at the end of the app. */
  closeAll(): Promise<void>
}

/** Remembers a working folder before and after an answer, so one click brings the files back. Lives in `undo/`. */
export interface Undo {
  /**
   * Remembers the folder as it is now. Quick when little has changed since the last time. `skipped` names what can't be brought back.
   * With `only` (paths from the folder, forward slashes) it saves just these files, or that they don't exist, and doesn't look at the rest.
   * Files named in `only` are saved even when .gitignore names them.
   */
  snapshot(folder: string, only?: string[]): Promise<{ id: string; skipped: { path: string; why: string }[] }>
  /** Compares the paths that both snapshots cover. */
  changes(before: string, after: string): Promise<FileChange[]>
  /** Brings the files that both snapshots cover back as they were in `before`. Files that are the same in both are not touched. A file that was changed again after `after` is left alone and named. `only`: these files and no others. */
  restore(folder: string, before: string, after: string, only?: ReadonlySet<string>): Promise<{ restored: string[]; left: { path: string; why: string }[] }>
  /** One file as it was in a snapshot. null: it wasn't there. undefined: the snapshot doesn't know it, or its copy is damaged. */
  read?(snapshot: string, name: string): Promise<Buffer | null | undefined>
  /** Keeps only these snapshots and frees the rest. */
  keepOnly(ids: string[]): Promise<void>
}
