import type { Effort } from './models.ts'
import type { Patience, Tuning } from './tuning.ts'
import type { Roles } from './connector.ts'
import type { When } from './schedule.ts'

/**
 * Setting profiles, measuring them, trying a change, and looking for something better.
 * A profile is how the app is tuned. It never holds keys, connections, phones, teams, budgets, permissions, folders or anything of a chat.
 */

/** What a profile holds. The profile in use and the settings are the same thing: a change of one is a change of the other. */
export interface ProfileValues {
  /** The installed engine the models run with. null: the one the app picks for this computer. */
  engineId: string | null
  /** The user's own values per model. Missing keys follow the tuner. */
  tuning: Record<string, Partial<Tuning>>
  mainModelId: string | null
  smallModelId: string | null
  roles: Roles
  patience: Patience
  overload: boolean
  unloadAfterMinutes: number
}
export interface Profile {
  id: string
  name: string
  /** What its picture is drawn from. Without a meaning, and never the same twice. */
  picture: string
  /** Exactly one is. */
  inUse: boolean
  values: ProfileValues
  /** Models and engines it names that aren't on this computer now, by the names they had. The app does without them until they are back. */
  missing: string[]
  createdAt: string
  changedAt: string
}
export interface Profiles {
  /** The one in use first, then by name. */
  all: Profile[]
  /** The profile that is used as soon as nobody is answering, or null. */
  waiting: string | null
  /** The last change taken over from a trial. `profiles.back` takes it back, also days later. null when there is none. */
  back: { /** What changed, in one sentence. */ what: string; at: string } | null
}
/** One line of a comparison, in words for the user. */
export interface Difference { /** What it is about, such as "Main model". */ what: string; a: string; b: string }

/** What one run saw. */
export interface Numbers {
  /** From sending a long text to the first word of the answer, in milliseconds. */
  firstWordMs: number
  /** Tokens per second. */
  read: number
  write: number
  /** The least RAM that was free at any moment, in bytes. */
  lowestRam: number
  /** The highest temperature of the card in degrees Celsius. null when nothing ran on it or it can't be read. */
  hottest: number | null
  /** Small tasks whose answers the app itself checks, so that faster but dumber is seen. */
  right: number
  tasks: number
  /** The names of the tasks it got wrong. */
  wrong: string[]
}
export type NumberKind = 'firstWordMs' | 'read' | 'write' | 'lowestRam' | 'hottest' | 'right'
export interface Compared {
  kind: NumberKind
  /** Before is the mean of the first and the third run. null when it couldn't be read. */
  before: number | null
  after: number | null
  /** `same`: the difference is smaller than the noise, so it says nothing. `unknown`: one side is missing. */
  verdict: 'better' | 'worse' | 'same' | 'unknown'
  /** How far two runs of the same thing can lie apart, in the unit of the number. */
  noise: number
}
/** Who was measured: a model with the values of a profile. */
export interface MeasuredSide { profileId: string | null; profile: string; modelId: string; model: string; engine: string }
export interface Measurement {
  id: string
  at: string
  /** One side alone, or two that were run in the order a, b, a. */
  a: MeasuredSide
  b?: MeasuredSide
  /** One run, or three in the order a, b, a. */
  runs: Numbers[]
  /** Only with two sides. */
  compared?: Compared[]
  /** The result in one or two plain sentences. */
  summary: string
}

/** A change that can be tried. There is no other kind, and none of them holds a command, a flag or an address. */
export type Change =
  | { kind: 'setting'; modelId: string; tuning: Partial<Tuning> }
  /** An engine that is installed. */
  | { kind: 'engine'; engineId: string }
  /** A model that is installed, as main or small model. */
  | { kind: 'model'; modelId: string; as: 'main' | 'small' | /** Beside the main one, for hard tasks. Nothing is set for it, so there is nothing to try. */ 'strong' }
export interface Trial {
  id: string
  change: Change
  /** What is different, in one sentence. */
  what: string
  startedAt: string
  /**
   * `running`: being measured. The settings in use are untouched all the time.
   * `ready`: measured, waits for the user's yes or no.
   * `failed`: the engine crashed, memory ran out, the app ended or somebody stopped it. `why` says so, and that the old settings are in use.
   */
  state: 'running' | 'ready' | 'failed'
  why?: string
  measurement?: Measurement
}

export interface SuggestionSource { title: string; /** Only to be opened by the user. */ url: string; /** Day of the source, such as 2026-12-24. null when it names none. */ date: string | null; /** Word for word from there, 15 words at most, cut by the app. It is somebody else's text. */ quote?: string }
/** Something the app found that may make it better. Nothing of it happens by itself. */
export interface Better {
  id: string
  /** `idea` is explained and linked, and there is nothing to click but the link. */
  kind: 'setting' | 'engine' | 'model' | 'idea'
  title: string
  /** What changes. */
  what: string
  why: string
  /** What it may bring. An expectation, not a measurement. */
  brings: string
  /** What can go wrong. */
  risk: string
  /** The licence as the source names it. null when it names none, or for a setting. Only truly open ones (Apache 2.0, MIT and equally free) can be fetched or tried. Everything else is an `idea`, and `risk` says why. */
  licence: string | null
  /** Where it was found. Empty for a setting that comes from this computer's own numbers. */
  sources: SuggestionSource[]
  /** Goes into `downloads.start` first. Missing when nothing has to be fetched, or it is here already. */
  get?: { engineId: string } | { modelId: string } | { shop: { repo: string; option: string } }
  /** Size of that download. */
  bytes?: number
  /** Goes into `trial.start`. Missing for an idea. */
  change?: Change
  foundAt: string
  /** A trial of it was taken over. */
  taken?: true
}
/** The note of a look that could only ask open sources. */
export const OPEN_LOOK = 'No search of the whole web is connected, so only open collections such as Wikipedia were asked. New ideas may be missing.'
export interface LookPlan { when: When; modelId: string; effort: Effort }
export interface Look {
  /** Newest first. Those the user put away are not here and don't come again. */
  found: Better[]
  /** When it last ran to its end. */
  lastAt: string | null
  /** What it couldn't do the last time, one sentence each. */
  notes: string[]
  /** Runs by itself at these times while the app is open. null: only by hand. */
  plan: LookPlan | null
  next: string | null
}

/** Only one of these runs at a time. */
export interface BetterJob { raceModelId?: string; kind: 'measure' | 'trial' | 'look'; /** What it does right now, in a few words. */ step: string; /** Steps done and steps in all. */ done: number; of: number; startedAt: string }
export interface BetterState {
  job: BetterJob | null
  /** The last trial, until the user says yes or no to it. */
  trial: Trial | null
  /** Why the last measurement by hand, or the last look, ended without a result. null when it didn't. */
  problem: string | null
  /** Which of the two it was. */
  problemOf?: 'measure' | 'look'
  /** Newest first, 30 at most. */
  measured: Measurement[]
  look: Look
}

export interface ProfilesApi {
  'profiles.list': { in: void; out: Profiles }
  /** Saves a copy under a name, of the one in use when no id is given. The one in use stays in use. */
  'profiles.copy': { in: { id?: string; name: string }; out: Profile }
  'profiles.rename': { in: { id: string; name: string }; out: Profile }
  /** Uses another profile. While something answers it waits, and `waiting` names it. The id of the one in use ends the waiting. */
  'profiles.use': { in: { id: string }; out: Profiles }
  /** Draws another picture for it. */
  'profiles.picture': { in: { id: string }; out: Profile }
  /** Not the one in use. */
  'profiles.remove': { in: { id: string }; out: Profiles }
  /** Empty when both are the same. */
  'profiles.compare': { in: { a: string; b: string }; out: Difference[] }
  /** Writes a file for another computer. `path` is a whole path that ends in .json. Models are in it by name, without folders. */
  'profiles.save': { in: { id: string; path: string }; out: void }
  /** Reads such a file as a new profile that isn't in use. `left` says in sentences what was not taken over, such as a model that isn't here. */
  'profiles.read': { in: { path: string }; out: { profile: Profile; left: string[] } }
  /** Takes back the last change that came from a trial, and only that. */
  'profiles.back': { in: void; out: Profiles }
}
export interface MeasureApi {
  'better.get': { in: void; out: BetterState }
  /** Measures a profile, the one in use when none is given. With `against` it compares: a is `profileId`, b is `against`. Comes back at once, the rest arrives as `better`. A message of the user ends it. */
  'measure.start': { in: { modelId: string; profileId?: string; against?: string }; out: BetterState }
  /** Ends whatever runs: a measurement, a trial or a look. */
  'better.stop': { in: void; out: BetterState }
}
export interface TrialApi {
  /** Puts the change into a copy of the profile in use and measures both. Comes back at once. */
  'trial.start': { in: { change: Change }; out: BetterState }
  /** The user's yes: the change goes into the profile in use. */
  'trial.keep': { in: void; out: BetterState }
  /** The user's no, or "I have read that it failed". */
  'trial.drop': { in: void; out: BetterState }
}
export interface LookApi {
  /** Looks for something better with this model. Comes back at once. */
  'look.start': { in: { modelId: string; effort: Effort }; out: BetterState }
  /** null: only by hand. */
  'look.plan': { in: { plan: LookPlan | null }; out: BetterState }
  /** Puts a suggestion away for good. */
  'look.drop': { in: { id: string }; out: BetterState }
  /** Takes an engine off the list, and its files too when the app downloaded it. Not one that a profile uses, and not the last one. */
  'engines.remove': { in: { id: string }; out: void }
}
export interface ProfilesPush { profiles: Profiles }
export interface BetterPush { better: BetterState }
