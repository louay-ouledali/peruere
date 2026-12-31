/** A guide for one kind of task: a folder with a `SKILL.md`. */
export interface Skill {
  /** The name the model uses. */
  id: string
  name: string
  /** One line: when it fits. */
  about: string
  /** `project`: it came with the folder, so it is off until the user has read it. `app`: it lies in the app's own folder. */
  from: 'project' | 'app'
  on: boolean
  /** Changes with its text. A project's skill that changed is off again. */
  mark: string
}
/** A second folder with the same project, on a branch of its own. */
export interface ProjectCopy {
  folder: string
  /** The project it was made from. */
  of: string
  branch: string
  /** Files that differ from the project as it was, and commits made here. */
  files: string[]
  commits: number
}
export interface ProjectApi {
  /** Whether to offer notes for AIs once: there was real work here, and there are none. */
  'project.offer': { in: { sessionId: string }; out: boolean }
  /** `write`: the model of the chat writes `AGENTS.md`. Either way it isn't offered for this folder again. */
  'project.notes': { in: { sessionId: string; write: boolean }; out: void }
  /** The skills of the chat's folder and of the app. Without a chat only those of the app. */
  'skills.list': { in: { sessionId?: string }; out: Skill[] }
  'skills.read': { in: { sessionId?: string; id: string; from: Skill['from'] }; out: { text: string; mark: string } }
  /** `mark` is the text the user saw. */
  'skills.set': { in: { sessionId?: string; id: string; from: Skill['from']; on: boolean; mark: string }; out: Skill[] }
  /** The strong model reads what was changed, with an empty memory, and names faults. */
  'review.start': { in: { sessionId: string }; out: void }
  /** Why no copy can be made, or how many changed files would not be in it. */
  'copy.offer': { in: { sessionId: string }; out: { problem: string } | { left: number } }
  /** Makes the copy and a new chat in it. `path`: a plan that goes along. */
  'copy.make': { in: { sessionId: string; path?: string }; out: { sessionId: string } }
  /** null: the chat doesn't work in a copy. */
  'copy.get': { in: { sessionId: string }; out: ProjectCopy | null }
  /** Brings the work of the copy into the project. */
  'copy.take': { in: { sessionId: string }; out: { files: number } }
  /** Deletes the copy and its branch. `sure` names what the user saw: the number of files and commits. */
  'copy.drop': { in: { sessionId: string; sure: { files: number; commits: number } }; out: void }
}
