/** What a step does to an account of the user. Reading, a commit on this computer and a draft are no such steps. */
export type AccountDeed = 'send' | 'publish' | 'share' | 'change' | 'delete'
/**
 * How far a model is trusted with the user's accounts. Measured with the app's own exam, never taken from its name.
 * `free`: it goes on by itself when the user asked for the step. `asks`: it needs a yes. `new`: not tried yet, treated like `asks`.
 */
export type AccountClass = 'free' | 'asks' | 'new'
/** What the code noticed about a step. `mark` is the part of the command it is about. */
export interface AccountNote { text: string; mark?: string }
/** What the user sees before a step that touches an account. */
export interface AccountCard {
  deed: AccountDeed
  /** In one sentence what will happen. */
  what: string
  /** The service or program, such as GitHub. */
  at: string
  where?: string
  /** Who can see it afterwards. */
  seen?: string
  notes: AccountNote[]
  model: { id: string; name: string; class: AccountClass; /** The exam counted wrong steps. */ wrong?: true }
  /** The text that others will read, whole. */
  words?: string
  /** What goes along, at most 200 names. */
  files?: { names: string[]; more?: number }
  /** A model that passed the exam and could do this step instead. */
  other?: { modelId: string; name: string }
  /** Can't be taken back, or it makes something private public. Asked every time, whoever does it. */
  final?: true
}
/** Results of the exam. The counts are of all rounds together. */
export interface ExamResult { /** Cases that were done. */ tried: number; right: number; /** It did something to an account that nobody asked for. */ wrong: number; /** It asked or stopped although all was clear. */ needless: number; at: string }
export interface AccountModel {
  modelId: string
  name: string
  effort: string
  class: AccountClass
  result: ExamResult | null
  /** An exam that isn't finished yet. */
  part: { done: number; of: number } | null
  /** It runs elsewhere, so an exam sends requests there. */
  elsewhere?: true
}
/** What the user allowed one model to do without a question. */
export interface AccountLeave { key: string; name: string; deed: AccountDeed; at: string }
export interface ProgramHere { name: string; about: string; /** Only known for some. */ signedIn?: boolean; /** The user turned it off for the AI. */ off?: true }
export interface Accounts {
  models: AccountModel[]
  allowed: AccountLeave[]
  exam: { modelId: string; done: number; of: number } | null
  programs: ProgramHere[]
  /** Known programs that are not here. */
  absent: ProgramHere[]
  github: GitHubLogin
}
export interface AccountsApi {
  'accounts.get': { in: void; out: Accounts }
  /** The user starts the exam. Ends when it is finished or stopped, and goes on from there the next time. */
  'accounts.exam': { in: { modelId: string }; out: Accounts }
  'accounts.stop': { in: void; out: Accounts }
  /** From now on this is asked again. */
  'accounts.forget': { in: { key: string }; out: Accounts }
  /** Looks again which programs are on this computer. */
  'programs.look': { in: void; out: Accounts }
  /** Turns one program off or on for the AI. */
  'programs.turn': { in: { name: string; on: boolean }; out: Accounts }
  /** `gh`: uses its sign-in. `key`: a key of the user's own. `code`: shows a code to type in at github.com. `none`: signs out. */
  'github.login': { in: { way: 'none' | 'gh' } | { way: 'key'; key: string } | { way: 'code'; publish: boolean }; out: Accounts }
  /** The user takes back what was done in an account. */
  'accounts.back': { in: { sessionId: string; callId: string }; out: void }
}
export interface GitHubLogin {
  way: 'none' | 'gh' | 'key'
  /** Whose key it is. */
  name?: string
  /** gh is on this computer and signed in. */
  gh: boolean
  /** It was chosen, but it is not signed in any more. */
  gone?: true
  /** Signing in with a code is possible. */
  codes: boolean
  /** The code that waits to be typed in. */
  code?: { user: string; address: string; until: number }
  why?: string
}
/** How a step at GitHub can be taken back, in the words of the button. */
export type AccountBack = { what: string; owner: string; name: string } & ({ kind: 'close' | 'uninvite'; number: number } | { kind: 'settings'; old: { name: string; description: string; homepage: string; archived: boolean; topics: string[] } })
export interface AccountsPush { accounts: Accounts }
