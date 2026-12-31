import type { ChatFile } from './files.ts'

/** Deep research: a run that the app leads, step by step. It is shown by the message that will hold the report, see `Message.research`. */

import type { Effort } from './models.ts'

export type ResearchSize = 'quick' | 'normal' | 'deep'
export type ReportKind = 'pdf' | 'docx' | 'html' | 'md'
/** About how many sources each size reads. */
export const RESEARCH_SOURCES: Record<ResearchSize, number> = { quick: 8, normal: 25, deep: 60 }
/** task: makes the task clear. plan: which questions to look into. read: searches and reads. outline, write: the report. check: every quote is looked up again. */
export type ResearchPhase = 'task' | 'plan' | 'read' | 'outline' | 'write' | 'check'

export interface ResearchQuestion {
  id: string
  text: string
  /** `thin`: little was found, and the report says so. */
  state: 'waiting' | 'working' | 'done' | 'thin'
  pages: number
  notes: number
}
export interface Research {
  /** The task in the words of the user. */
  task: string
  size: ResearchSize
  /** `needs-you`: in the phase task it waits for `answers`, in the phase plan for a yes to the questions. `paused`: stopped by the user or by a closed app. It can go on. */
  state: 'working' | 'needs-you' | 'paused' | 'done' | 'failed'
  phase: ResearchPhase
  /** What it does right now, in a few words. */
  doing?: string
  /** At most three questions back to the user. */
  asks?: string[]
  questions: ResearchQuestion[]
  pagesRead: number
  /** Pages the report can use. */
  sourcesUsed: number
  /** What the user wrote in the middle. */
  wishes: string[]
  /** Sections of the report, once there is an outline. */
  sections?: { title: string; done: boolean }[]
  /** null while there is nothing to measure yet. */
  secondsLeft: number | null
}

/** How long a size takes, as far as the app knows. */
export interface ResearchGuess { size: ResearchSize; sources: number; /** null when the speed of the model was never measured. */ seconds: number | null }
/** What the user sees when the AI proposes a research. It is the `input` of that call. It begins when the user agrees and the answer is finished. */
export interface ResearchCard { task: string; size: ResearchSize; guesses: ResearchGuess[] }

export interface ResearchApi {
  /** An honest guess from the measured speed of the session's model, or of `modelId` for a chat that has none yet. null when it was never measured. */
  'research.estimate': { in: { sessionId?: string; modelId?: string; effort?: Effort }; out: ResearchGuess[] }
  /** In a session of kind chat that is idle. The report comes as the answer to this message. `alone`: nobody is there to answer, so it asks nothing and takes its own plan. */
  'research.start': { in: { sessionId: string; task: string; size: ResearchSize; alone?: boolean }; out: { messageId: string } }
  /** Answers to `asks`, in the same order. An empty one leaves it to the app. */
  'research.answer': { in: { sessionId: string; answers: string[] }; out: void }
  /** Yes to the plan, with the questions as the user wants them: 1 to 10. */
  'research.plan': { in: { sessionId: string; questions: string[] }; out: void }
  /** Something the user adds in the middle, such as "leave out prices". Counts from the next step on. */
  'research.say': { in: { sessionId: string; text: string }; out: void }
  /** Goes on with a run that is paused. `chat.stop` pauses it. */
  'research.goOn': { in: { sessionId: string }; out: void }
  /** Reads nothing more and writes the report from what is there. */
  'research.finish': { in: { sessionId: string }; out: void }
  /** A file of a finished report, named after its title, with the addresses in the list of sources. It belongs to the session, but no message shows it. The same one comes back when it is asked for again. */
  'research.save': { in: { sessionId: string; messageId: string; as: ReportKind }; out: ChatFile }
}
