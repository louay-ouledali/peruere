/** Everything of the user in one file, and back again. */
export const WHOLE_PARTS = ['chats', 'memory', 'prompts', 'bots', 'follow', 'jobs', 'collections', 'pages', 'notes', 'looks', 'settings'] as const
export type WholePart = (typeof WHOLE_PARTS)[number]
export const WHOLE_NAMES: Record<WholePart, string> = { chats: 'Chats', memory: 'Memory', prompts: 'Prompts', bots: 'Bots', follow: 'Followed things', jobs: 'What bots do', collections: 'Collections', pages: 'Kept pages', notes: 'Notes', looks: 'Looks', settings: 'Settings' }
/** What the file never holds. The same words stand in the file itself. */
export const NOT_IN_IT = 'Not in it: keys, passwords, sign-ins, paired phones, models, calendar addresses, what you allowed for always, checks, what the AI did, rehearsals, listening, the bell and quiet time.'
/** `all`: in the file. `fresh`: not here yet. */
export interface FoundPart { part: WholePart; all: number; fresh: number }
export interface FoundWhole {
  token: string
  /** When it was written. */
  at: string
  parts: FoundPart[]
  /** What would come into the memory, word for word, because every chat reads it. */
  facts: string[]
  /** So many things could not be read and are left out. */
  left: number
}
export interface WholeApi {
  /** Writes everything into one file. `files`: also those the user sent in chats and put into collections. */
  'whole.write': { in: { path: string; files: boolean }; out: { chats: number; files: number; /** So many files had no room or are no longer there. */ left: number; bytes: number; /** Chats that were too long, so only their newest messages are in it. */ short: number } }
  /** Looks into such a file. Nothing is taken in yet. */
  'whole.read': { in: { path: string }; out: FoundWhole }
  /** Takes in what isn't here yet. Only `settings` replaces something, and only when it is named. */
  'whole.take': { in: { token: string; parts: WholePart[] }; out: { taken: Partial<Record<WholePart, number>>; left: number } }
  /** The user changed their mind. */
  'whole.drop': { in: { token: string }; out: void }
}
