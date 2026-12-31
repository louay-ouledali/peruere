import type { Cost } from './connector.ts'
import type { Effort } from './models.ts'

/** Two models in one session: a strong one that plans, decides and speaks, and a light one that does the simple work. `Session.modelId` is always the strong one, so whoever knows nothing about pairs still shows the session. */

export type Half = 'strong' | 'light'
/**
 * What may leave this computer for the strong one.
 * `needed`: everything the work needs, also files and pages.
 * `words`: only the user's words, the plan and the reports. Files, pages and outputs never go out word for word. Names of files can.
 * Things that look like keys are left out in both cases.
 */
export type Leaves = 'needed' | 'words'

export interface Pair {
  /** The light model. It has to be able to run at the same time as the strong one, so at least one of the two runs elsewhere. */
  light: string
  /** How long the light one may think. */
  effort: Effort
  /** The window of the light one. */
  contextTokens: number
  /** With `words` the light one has to run on this computer. */
  leaves: Leaves
  /** The most this session may spend, in US dollars, since it began. null: no limit besides the one for the month. */
  limitUsd: number | null
}
/** What the user chooses. The service fills in the rest: missing fields stay as they are, or get what suits the light model. */
export type PairInput = Pick<Pair, 'light'> & Partial<Pair>

/** Why the light one went on alone. */
export type AloneWhy =
  /** No internet, or nobody answers there. */
  | 'away'
  /** Nothing left to pay with at the provider. */
  | 'credits'
  /** The limit of this session is reached. */
  | 'limit'
  /** The budget of the month is used up. */
  | 'budget'
  /** The provider said no, or it broke off, was silent for too long or gave nothing. */
  | 'failed'
export interface Alone { why: AloneWhy; /** One or two plain sentences for the user. */ text: string }

/** One piece of the plan. The light one does it with an empty memory. */
export interface MixPiece {
  id: string
  /** The call of the strong one that gave it out. */
  call?: string
  /** A few words. */
  title: string
  /** What to do, as the strong one wrote it. */
  what: string
  /** Files, pages or places it is about. Empty when the strong one named none. */
  where: string
  /** How to see that it worked. Empty when there is nothing to check. */
  check: string
  /** `refused`: the user said no to a step of it, so nobody tries it again. */
  state: 'waiting' | 'working' | 'done' | 'failed' | 'refused' | 'stopped'
  /** Who does it now, or did it last. A piece that failed twice goes to the strong one, unless only words may leave. */
  by: Half
  /** How often it was begun, 0 to 3. */
  tries: number
  /** The short report about it. */
  report?: string
  /** What the app itself saw, not what a model says: the last command and whether it worked. Missing when no command ran. */
  checked?: { command: string; ok: boolean }
  /** Files were changed and no command ran after that. */
  unchecked?: true
}

/** On an answer in a session with a pair. */
export interface Mix {
  /** Who speaks in this answer. */
  by: Half
  /** Who decided that. */
  chosen: 'rule' | 'user' | 'app'
  /** Why this one, in one sentence. */
  why: string
  /** The strong one couldn't go on, so the light one did. `by` is then `light`. */
  alone?: Alone
  /** The plan, in the order it is done. Missing when there was none. */
  pieces?: MixPiece[]
}

/** What one model did for an answer. */
export interface Share {
  modelId: string
  half: Half
  /** How often it was asked. */
  calls: number
  readTokens: number
  cachedTokens: number
  writtenTokens: number
  seconds: number
  /** Missing when it cost nothing. null when nobody knows the price. */
  cost?: Cost | null
}

/** A model that could be the light one next to a strong one. */
export interface PairOffer { modelId: string; name: string; /** It runs on this computer. */ here: boolean; /** The window it would get. */ contextTokens: number; /** What can be chosen with it. */ leaves: Leaves[]; /** Why it doesn't work with this strong one. The other fields say nothing then. */ problem?: string }

export interface MixApi {
  /** The models that could be the light one next to this one, the best first. Those with a problem come last. */
  'pair.offers': { in: { modelId: string }; out: PairOffer[] }
  /** What this session has spent since it began, all models together. `unpriced`: calls whose price nobody knows. */
  'pair.spent': { in: { sessionId: string }; out: { usd: number; unpriced: number; limitUsd: number | null } }
}
