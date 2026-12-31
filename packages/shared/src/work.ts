import type { Half } from './mix.ts'

/**
 * What is being done in a session, in order: the list a model wrote for its own work, a plan, the pieces of a pair or a research.
 * Only the list of the model is kept, as `work.changed` in the log. The others are read from where they are anyway, so nothing is written down twice.
 */

export type WorkFrom = 'model' | 'plan' | 'pair' | 'research'
/** `look`: it is there, but nobody has said yet that it is right. `stopped`: it was cut off in the middle. */
export type WorkState = 'open' | 'working' | 'done' | 'look' | 'failed' | 'skipped' | 'stopped'
export interface WorkTask {
  /** Stays the same when the order changes. */
  id: string
  title: string
  state: WorkState
  /** What happens in it right now, said by the app and not by the model. Only while it is worked on. */
  now?: string
  /** How long it took. */
  seconds?: number
  tries?: number
  /** Which one of a pair does it. */
  by?: Half
  /** Why it is not simply done. */
  why?: string
  /** A check that the app ran has passed for it. */
  proven?: boolean
}
/** What the user can do with a list. `order`: move an open task. `stop`: rest after the one that is being done. `close`: put the list away. */
export type WorkMay = 'add' | 'words' | 'order' | 'skip' | 'stop' | 'close'
export interface WorkList {
  sessionId: string
  from: WorkFrom
  tasks: WorkTask[]
  /** Somebody works on it at this moment. */
  runs: boolean
  /** It rests after the task that is being done. */
  stops?: boolean
  may: WorkMay[]
}

/** One task of the model's list, as it stands in the log. */
export interface WorkNote {
  id: string
  title: string
  state: 'open' | 'working' | 'done' | 'skipped'
  /** When it was begun, or begun again. */
  since?: string
  /** How long it was worked on before that. */
  seconds?: number
  proven?: true
  /** The user added it, so the model can't lose it when it writes its list anew. */
  own?: true
}
export type WorkChange =
  | { do: 'add'; title: string }
  | { do: 'words'; id: string; title: string }
  /** `to`: the place it gets, from 1. */
  | { do: 'move'; id: string; to: number }
  | { do: 'skip'; id: string }
  /** A task that was skipped is open again. */
  | { do: 'back'; id: string }
  /** Rests after the task that is being done, or doesn't after all. */
  | { do: 'stop'; on: boolean }
  | { do: 'close' }

export interface WorkApi {
  /** null when nothing is being done here. */
  'work.get': { in: { sessionId: string }; out: WorkList | null }
  'work.change': { in: { sessionId: string } & WorkChange; out: WorkList | null }
}
export interface WorkPush { work: { sessionId: string; list: WorkList | null } }

/** The task the line shows: the one that is being done, else the next one. */
/** How far it is. Skipped ones don't count, and the one being done counts half. `at` is its place among them. */
export function workPart({ tasks }: Pick<WorkList, 'tasks'>): { part: number; at: number; all: number } {
  const all = tasks.filter((t) => t.state !== 'skipped'), done = all.filter((t) => t.state === 'done').length, half = all.some((t) => t.state === 'working') ? 0.5 : 0
  return { part: all.length ? Math.min(1, (done + half) / all.length) : 1, at: Math.min(all.length, done + 1), all: all.length }
}
