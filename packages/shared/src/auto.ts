import type { Effort } from './models.ts'

/** Auto: the app picks the model, the thinking, or both. Two switches, each on its own. `Session.modelId` and `effort` always say what is in use, so whoever doesn't know Auto still shows the right thing. */
export interface Auto { model: boolean; effort: boolean }

export type WorkKind = 'talk' | 'words' | 'facts' | 'news' | 'sums' | 'code' | 'plan' | 'document' | 'pictures' | 'work'
/** Easy, middle, hard. */
export type Weight = 0 | 1 | 2
/** How hard a task is, from 0 to 1, and how sure that is. */
export interface Grade { kind: WorkKind; hard: number; sure: number }

/** Why the app changed the model or the thinking in the middle, or before an answer. */
export type AutoWhy = 'hard' | 'tests' | 'same' | 'gave-up' | 'limit' | 'again' | 'wrong' | 'user' | 'offline' | 'easy' | 'store'
/** On an answer in a session with Auto. */
export interface AutoNote {
  /** What it began with. */
  from?: { modelId: string; effort: Effort }
  why: AutoWhy
  /** One quiet sentence above the answer. Missing when there is nothing the user has to know. */
  text?: string
  /** The model the user can stay with instead. */
  stay?: string
  /** A model in the cloud that could do better, when the user wants to be asked each time. */
  offer?: { modelId: string; name: string }
  /** How hard the task was found to be. Numbers and a kind, never words of the user. */
  grade?: Grade
}

/** `never`, `ask`: each time, `own`: by itself, up to the limit. */
export type AutoCloud = 'never' | 'ask' | 'own'

/** Why an answer counts as not good enough: handed over, had to think more, asked again, called wrong, went back before it, stopped, or thought until the limit without an answer. */
export type Sign = 'handed' | 'more' | 'again' | 'wrong' | 'back' | 'stopped' | 'limit'
/** One change that came from experience: this model thinks more or less with this kind of work. */
export interface LearnedStep {
  at: string
  modelId: string
  kind: WorkKind
  weight: Weight
  from: Effort
  to: Effort
  /** `watching`: it still has to show that it is good. `back`: it got worse, so it was taken back. */
  state: 'watching' | 'kept' | 'back'
}
/** What the app learned about its models on this computer. Numbers and kinds, never words of the user. */
export interface Learned {
  /** Answers that counted, and small tasks of the app's own. */
  answers: number
  tries: number
  /** The newest first. */
  steps: LearnedStep[]
  /** Kinds of work that turned out harder than they look. */
  harder: WorkKind[]
  lastTry: { at: string; modelId: string; tasks: number; right: number } | null
  /** It is trying something right now. */
  trying: boolean
  /** Windows noted a fault of the graphics card or the hardware then. Nothing is tried until the user turns it on again. */
  fault: string | null
}
