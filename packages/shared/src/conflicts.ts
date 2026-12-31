/** Two versions of the same lines, after a merge, a rebase or the like stopped. */
export interface ConflictPlace {
  /** Names it by its words, so it stays the same when lines above it move. */
  id: string
  /** Its first line in the file as it is now, and its last one. */
  from: number
  to: number
  /** What the user had. In a rebase Git calls this the other side, here it is always the user's. */
  mine: string
  theirs: string
  /** How it was before both changed it. Missing when Git doesn't have it. */
  was?: string
}
export interface ConflictFile {
  path: string
  /** Empty when the file holds no two versions, or can't be shown. Then one side is taken as a whole. */
  places: ConflictPlace[]
  /** Its text can't be shown. `other`: a link or another project, which is settled in the terminal. */
  only?: 'binary' | 'large' | 'closed' | 'other'
  /** This side has the file no more. */
  gone?: 'mine' | 'theirs' | 'both'
  /** The marks in it can't be read, so somebody has to look at the file. */
  broken?: true
  /** The file as the user sees it now. Nothing is written over one that is another meanwhile. */
  mark: string
}
export interface Conflicts {
  /** What stopped. Missing: no more than files with two versions, as after `git stash pop`. */
  kind?: 'merge' | 'rebase' | 'cherry-pick' | 'revert'
  /** What the other side is called: a branch or a commit. Only a name. */
  other?: string
  files: ConflictFile[]
  /** Settled already. They can be begun anew. */
  settled: string[]
  /** So many more lie in the same project, but outside of this folder. */
  outside: number
  /** Why it can't go on now. */
  waits?: string
}
/** `mine`, `theirs`: that side. `both`: one after the other, in the order in which they stand. `done`: the file is right as it is now. */
export type ConflictDeed = 'mine' | 'theirs' | 'both' | 'done'
export interface ConflictsApi {
  /** null: nothing stopped and no file has two versions. */
  'project.conflicts': { in: { sessionId: string }; out: Conflicts | null }
  /** Without `place` the whole file, and only when no place is left in it. */
  'project.settle': { in: { sessionId: string; path: string; mark: string; place?: string; do: ConflictDeed }; out: void }
  /** Brings both versions of a file back, as they were when it stopped. */
  'project.unsettle': { in: { sessionId: string; path: string }; out: void }
  /** Goes on when all is settled, or gives it up. `ended`: false when it stopped again at the next commit. */
  'project.finish': { in: { sessionId: string; do: 'go on' | 'give up' }; out: { ended: boolean } }
}

const LINES = 60
/** One place as a message for the AI. The lines come out of files, so they stand in fences that they can't end. */
export function aboutConflict(path: string, p: ConflictPlace): string {
  const all = [p.mine, p.theirs, p.was ?? ''], fence = '`'.repeat(Math.max(3, ...(all.join('\n').match(/`+/g) ?? []).map((f) => f.length + 1)))
  const block = (name: string, t: string): string => { const l = t.replace(/\r?\n$/, '').split(/\r?\n/); return `${name}:\n${fence}\n${l.slice(0, LINES).join('\n')}${l.length > LINES ? '\n...' : ''}\n${fence}` }
  return `In \`${path}\`, lines ${p.from} to ${p.to}, two versions of the same place clash.\n\n${block('Mine', p.mine)}\n\n${block('The other one', p.theirs)}${p.was === undefined ? '' : `\n\n${block('Before both', p.was)}`}\n\nPut them together so that both changes still work, write the result into the file in place of the marked lines, and leave out the lines with the marks. Change nothing else. If they can't both be true, ask me first.`
}
