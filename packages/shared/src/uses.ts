/** One place in which a name stands. Lines and columns count from 1. */
export interface UsePlace { path: string; line: number; col: number; /** The whole line, without the space before it. */ text: string }
/**
 * All places of a name.
 * `by`: `code` when the TypeScript of the project told them, so only the same thing is meant. `words` when every place counts where the word stands.
 */
export interface Uses {
  name: string; by: 'code' | 'words'; all: UsePlace[]; /** How each of the files is right now, for `project.rename`. */ marks: Record<string, string>
  /** Where the question began. Only with `code`. */ from?: UsePlace
  /** The project has a TypeScript that could tell it better. It is a program of the project, and this chat would have to ask before it runs one. */ can?: true
  /** Why it can't be renamed, or why only the word was looked for. */ why?: string
  /** It can't be renamed from here. `why` says the reason. */ stuck?: true
  /** Files in which it stands too, but which stay as they are: Git ignores them, or something else is meant there. */ left: string[]
  /** There are more places than these, so they can't all be changed at once. */ more: boolean
}
export interface UsesApi {
  /** `code`: the user wants the TypeScript of the project to be asked, also when this chat would have to ask first. */
  'project.uses': { in: { sessionId: string; name: string; path?: string; line?: number; code?: boolean }; out: Uses }
  /** Changes all places in one step. `clash`: nothing was changed, because the new name stands in these files already. `sure` changes it all the same. `without`: places that stay, only with `words`. */
  'project.rename': { in: { sessionId: string; name: string; to: string; from?: { path: string; line: number; col: number }; marks: Record<string, string>; without?: { path: string; line: number; col: number }[]; sure?: boolean }; out: { taken?: string; places: number; files: number; clash?: string[] } }
}
