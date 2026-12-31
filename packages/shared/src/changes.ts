import type { ProjectCheck } from './until.ts'

/** All that is different in a project: from the last commit, or without Git from how the files were when this chat began to change them. */
export interface ChangedFile {
  path: string
  kind: 'added' | 'changed' | 'deleted'
  added: number
  removed: number
  /** Only its name is shown. `closed`: it may hold passwords or keys. */
  only?: 'binary' | 'large' | 'closed'
  /** The user looked at all of it and keeps it. Gone as soon as it changes again. */
  kept?: true
}
export interface ProjectChanges {
  from: 'git' | 'chat'
  /** Missing without Git, and when no branch is chosen. */
  branch?: string
  files: ChangedFile[]
  /** So many more are different, but not listed. */
  more: number
}
/** One check that really ran in this chat. Read from the log, never from what the model says. */
export interface RanCheck {
  kind: ProjectCheck['kind']
  command: string
  /** `old`: it passed, but something was changed after it. */
  state: 'passed' | 'failed' | 'old'
  /** When its output says so. */
  tests?: { passed: number; all: number }
  at: string
}
export interface Proven {
  /** This chat changed something in the folder. */
  changed: boolean
  /** The newest run of each kind. */
  ran: RanCheck[]
  /** Checks this project has, of kinds that nobody ran since the last change. */
  open: ProjectCheck[]
}
const PROVEN: Record<ProjectCheck['kind'], Record<RanCheck['state'], string>> = {
  tests: { passed: 'The tests pass', failed: 'The tests fail', old: 'The tests passed, but something was changed since' }, types: { passed: 'The types are right', failed: 'The types are not right', old: 'The types were right, but something was changed since' },
  build: { passed: 'It builds', failed: 'It does not build', old: 'It did build, but something was changed since' }, style: { passed: 'The style is right', failed: 'The style is not right', old: 'The style was right, but something was changed since' },
}
export const provenWords = (r: RanCheck): string => `${PROVEN[r.kind][r.state]}.${r.tests && r.state !== 'old' ? ` ${r.tests.passed} of ${r.tests.all}.` : ''}`
/** Something of the project that a message can name with "@". `in`: the file a name stands in. */
export interface Named { kind: 'file' | 'folder' | 'name'; name: string; in?: string }
/** Lines that belong together, with a few that are the same around them. */
export interface ChangePiece {
  /** Names it by its words, so it stays the same when lines above it move. */
  id: string
  /** Its first line in the file as it was, and as it is. */
  was: number
  is: number
  lines: { sign: '+' | '-' | ' '; text: string }[]
  kept?: true
}
export interface FileChanges {
  file: ChangedFile
  pieces: ChangePiece[]
  /** The file as the user sees it now. Nothing is taken back from a file that is another one meanwhile. */
  mark: string
}
/** What saving would do now. Saving means a commit, only on this computer. */
export interface SaveLook {
  /** Missing when no branch is chosen. */
  branch?: string
  /** There is no Git yet, so saving begins it. */
  begins?: true
  /** So many files go in. */
  files: number
  /** They may hold a password or a key, so they stay out as long as the user doesn't choose them. */
  held: { path: string; why: 'name' | 'key' }[]
  /** From the names of the files, until a better one is there. */
  title: string
  /** Git doesn't know who the user is, so they give a name and an address with it. */
  nobody?: true
  /** Why it can't be saved now. */
  problem?: string
}
export interface Saved { sha: string; title: string; files: number; /** So many stayed out. */ left: number }
export interface Branch { name: string; now?: true; /** The day of its newest commit. */ at: string; title: string }
export interface Branches { all: Branch[]; /** Why none can be chosen now. A new one can still be made when `make` is there. */ problem?: string; make?: true }
/** One folder of the project, for looking around. */
export interface FolderList { /** From the folder of the project, empty for that one itself. */ path: string; folders: string[]; files: string[]; /** Folders with downloaded or built things, which are not opened. */ left: string[]; /** So many are not in the list. */ more: number }
/** A file of the project as it is now. */
export interface FileText { path: string; /** Missing when it can't be shown, and `only` says why. */ text?: string; only?: ChangedFile['only']; /** How it is right now, for `project.write`. Only with `text`. */ mark?: string; /** A picture, as an address that holds it whole. */ picture?: string; /** A notebook as Markdown, with what it printed. Also there when the file itself is too large. */ page?: string }
export type PieceDeed = 'back' | 'keep' | 'unkeep'
export interface ChangesApi {
  /** null: there is nothing to compare with. */
  'project.changes': { in: { sessionId: string }; out: ProjectChanges | null }
  'project.change': { in: { sessionId: string; path: string }; out: FileChanges }
  /** Without `piece` the whole file. `back` brings the lines back as they were, `taken` then names it for `project.return`. */
  'project.piece': { in: { sessionId: string; path: string; mark: string; piece?: string; do: PieceDeed }; out: { taken?: string } }
  /** Brings back what was taken back. It says so when the file was changed again since. */
  /** Files, folders and names of the project that fit these words, the best first. */
  'project.names': { in: { sessionId: string; words: string }; out: Named[] }
  'project.folder': { in: { sessionId: string; path: string }; out: FolderList }
  /** `path` as somebody wrote it: the end of a name is enough when only one file ends like this. */
  'project.read': { in: { sessionId: string; path: string }; out: FileText }
  /** Writes what the user wrote themselves. `mark` as it came with `project.read`, or empty for a file that isn't there yet. It is refused when the file changed since. `taken` names it for `project.return`, and is missing when nothing was different. */
  'project.write': { in: { sessionId: string; path: string; mark: string; text: string }; out: { path: string; mark: string; taken?: string } }
  /** For each name the file of the project it means, or null. */
  'project.where': { in: { sessionId: string; names: string[] }; out: (string | null)[] }
  /** What the checks of this chat have shown since the last change. */
  'project.proven': { in: { sessionId: string }; out: Proven }
  'project.look': { in: { sessionId: string }; out: SaveLook }
  /** Asks the model once what changed, in a few words. */
  'project.name': { in: { sessionId: string }; out: { title: string } }
  /** `also`: files out of `held` that go in all the same. */
  'project.save': { in: { sessionId: string; title: string; also?: string[]; person?: { name: string; mail: string } }; out: Saved }
  'project.branches': { in: { sessionId: string }; out: Branches }
  /** Goes to a branch, or makes a new one from here. */
  'project.branch': { in: { sessionId: string; name: string; make?: boolean }; out: void }
  'project.return': { in: { sessionId: string; taken: string }; out: void }
}
/** Something changed in the folder of this chat, so whoever shows it asks again. */
export interface ChangesPush { 'project.changed': { sessionId: string } }

/** A word of the user about some lines, as a message for the AI. */
export function aboutLines(path: string, from: number, to: number, lines: readonly string[], words: string): string {
  // The fence is longer than any in the lines, so they can't end it.
  const fence = '`'.repeat(Math.max(3, ...(lines.join('\n').match(/`+/g) ?? []).map((f) => f.length + 1)))
  return `In \`${path}\`, ${from === to ? `line ${from}` : `lines ${from} to ${to}`}:\n${fence}\n${lines.slice(0, 60).join('\n')}${lines.length > 60 ? '\n...' : ''}\n${fence}\n${words.trim()}`
}
