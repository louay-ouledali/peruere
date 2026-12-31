/** One place in which the words stand. `text` is the part of the line that is shown, and `from` to `to` are the words in it. */
export interface FoundPlace { line: number; /** Where it begins in the whole line, counted from 1. */ col: number; text: string; from: number; to: number }
export interface FoundFile { path: string; /** How the file is right now, for `project.replace`. */ mark: string; places: FoundPlace[]; /** How often they stand in it, when that is more than what is shown. */ all: number }
export interface FoundWords { files: FoundFile[]; /** It isn't everything: too many places, too many files or too little time. */ more: boolean }
/** A whole file, or one place in it. */
export interface ReplaceAt { path: string; mark: string; at?: { line: number; col: number }[] }
export interface FindApi {
  /** Words in all files Git doesn't pass over. With small letters only, large and small ones are the same. A new search of the same chat ends the one before. */
  'project.find': { in: { sessionId: string; words: string }; out: FoundWords }
  /** Puts `to` in the place of the words, in all of these at once or in none. `at` missing: everywhere in the file. */
  'project.replace': { in: { sessionId: string; words: string; to: string; only: ReplaceAt[] }; out: { taken: string; places: number; files: number } }
}
