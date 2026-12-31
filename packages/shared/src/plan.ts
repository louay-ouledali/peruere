import type { AppEvent } from './events.ts'
import type { Half } from './mix.ts'
import type { Effort } from './models.ts'

/** A Markdown file of the folder as it is on the disk. `mark` changes with every change of its content. */
export interface PlanText { path: string; text: string; mark: string; tasks: PlanTask[] }
export interface PlanApi {
  /** The Markdown files of the folder, those in `plans` first. */
  'plan.files': { in: { sessionId: string }; out: string[] }
  /** null when it is still the one with the mark `known`. */
  'plan.read': { in: { sessionId: string; path: string; known?: string }; out: PlanText | null }
  /** Ticks one task or takes the tick away. Nothing but this one letter changes. `line` counts from 1. */
  'plan.tick': { in: { sessionId: string; path: string; mark: string; line: number; done: boolean }; out: PlanText }
  /** Saves what the user wrote over the text with this mark. When the file is another one by now, nothing is saved and `clash` holds what is there. */
  'plan.save': { in: { sessionId: string; path: string; mark: string; text: string }; out: { saved: PlanText } | { clash: PlanText } }
  /** Keeps a plan the user brought along, as a new file in `plans`. Nothing that is there is written over. */
  'plan.insert': { in: { sessionId: string; name: string; text: string }; out: PlanText }
  /** The strong model of this chat says which files and checks are missing. It only proposes. */
  'plan.gaps': { in: { sessionId: string; path: string; mark: string }; out: PlanGap[] }
  /** Writes one line the user agreed to into a task: `line` is the one of the task, from 1. */
  'plan.field': { in: { sessionId: string; path: string; mark: string; line: number; field: PlanField; value: string }; out: PlanText }
  /** The run of this chat, or null when none was started. */
  'plan.run': { in: { sessionId: string }; out: PlanRun | null }
  /** Begins with the first open task. `mark` is the text the user saw. It ends plan mode. */
  'plan.start': { in: { sessionId: string; path: string; mark: string; light?: string | null; haste?: Haste }; out: void }
  /** Changes the second model or the pace of the run, from the next task on. */
  'plan.how': { in: { sessionId: string; light?: string | null; haste?: Haste }; out: void }
  /** Models on this computer that could take the simple tasks, one after the other with the model of the chat. */
  'plan.helpers': { in: { sessionId: string }; out: { modelId: string; name: string; problem?: string }[] }
  'plan.go': { in: { sessionId: string }; out: void }
  /** After the task that runs now. `chat.stop` stops at once. */
  'plan.pause': { in: { sessionId: string }; out: void }
  /** `right`: the user has looked, and it is as it should be. `note` tells the next try what was wrong. */
  'plan.task': { in: { sessionId: string; key: string; do: 'skip' | 'redo' | 'right'; note?: string }; out: void }
}
export interface PlanPush { 'plan.run': { sessionId: string; run: PlanRun | null } }
/** The plan that is carried out in a chat. The file says which tasks there are and which are done, this says how far the work on them is. */
export interface PlanRun {
  id: string
  path: string
  /** `pausing`: the task that runs now is still finished. `waits`: nothing goes on until the user has looked at something. */
  state: 'working' | 'pausing' | 'paused' | 'waits' | 'done'
  /** A second model on this computer for simple tasks. Only one of the two fits into the memory, so they take turns. Normal chats don't have this. */
  light?: PlanLight
  haste?: Haste
  /** Why it rests, or what is still open. */
  why?: string
  /** Only tasks something happened with. */
  tasks: RunTask[]
}
/** `gentle`: breaks between the tasks, and never another model by itself. `normal`: a break when the card is hot. `fast`: no breaks. */
export type Haste = 'gentle' | 'normal' | 'fast'
export interface PlanLight { modelId: string; effort: Effort; contextTokens: number }
/**
 * `look`: done, and a person has to see whether it is right. `unchecked`: done, and the plan names no way to check it. `refused`: the user said no to a step.
 * `stopped`: cut off in the middle, it is begun again. `open`: it shall be done again.
 */
export type TaskState = 'working' | 'done' | 'look' | 'unchecked' | 'failed' | 'refused' | 'skipped' | 'stopped' | 'open'
export interface RunTask {
  /** Its title, with a number in front when several have the same. Lines move, titles stay. */
  key: string
  title: string
  state: TaskState
  /** The answer in which it was done. Its changes can be undone there. */
  messageId?: string
  /** Who did it last. */
  by?: Half
  tries: number
  check?: PlanCheck
  report?: string
  /** What the next try has to know. */
  note?: string
  /** Changed files that decide what a check proves, its own and those of tasks before it, as long as nobody has looked at them. There, even when empty, once the app has compared the files. */
  tests?: string[]
  /** The app couldn't see which files were changed. */
  unsure?: true
  /** The user has looked at these and says they are right. With `unsure` beside it that is settled too. */
  settled?: string[]
  /** The light one could not do it, so the strong one takes it when its turn comes. */
  up?: true
  /** How often the strong one read this work, and which answer it read last. */
  second?: { times: number; of: string }
}
/** The run as it stands in the log. A new start takes the place of the one before. */
export function runOf(events: AppEvent[]): PlanRun | null {
  let head: Omit<PlanRun, 'tasks'> | null = null, tasks: RunTask[] = []
  for (const e of events) {
    if (e.type === 'plan.run') { if (head?.id !== e.run.id) tasks = []; head = e.run }
    else if (e.type === 'plan.task' && head?.id === e.run) { const at: number = tasks.findIndex((t) => t.key === e.task.key); tasks = at < 0 ? [...tasks, e.task] : tasks.with(at, e.task) }
  }
  return head && { ...head, tasks }
}
export type PlanField = 'files' | 'check' | 'who'
/** Something a task lacks, and what could stand there. */
export interface PlanGap { line: number; title: string; field: 'files' | 'check'; value: string }
/** How to see that a task worked: a command that code runs, or something a person has to look at. */
export interface PlanCheck { kind: 'command' | 'seen'; text: string }
export interface PlanTask {
  /** Its place in the plan, from 1. */
  n: number
  title: string
  done: boolean
  /** It has a box that can be ticked. Steps in headings and plain lists have none. */
  box: boolean
  /** First and last line in the file, from 1. */
  line: number
  end: number
  /** The heading it stands under. */
  part: string
  files: string[]
  check: PlanCheck | null
  /** The places of the tasks it needs first. */
  after: number[]
  /** The half of a pair somebody chose for it in the file. */
  who: 'strong' | 'light' | null
  /** What stands below its title, without the space in front. */
  text: string
  /** The lines of what was named in it, so that single ones can be changed. */
  at: { files?: number; check?: number; after?: number; who?: number }
}
export interface PlanRead { title: string; /** What stands before the first task. */ intro: string; tasks: PlanTask[] }
