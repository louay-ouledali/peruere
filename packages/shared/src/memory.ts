/** How the AI keeps things. `self`: by itself, and the user sees each line. `ask`: each line waits for a yes. `off`: nothing is written down and nothing is used, what is there stays. */
export type Remembering = 'self' | 'ask' | 'off'

/** One thing the AI knows in every chat: a short sentence. */
export interface Fact {
  id: number
  text: string
  /** The project it belongs to. It counts for work in this folder and below it. null: it is about the user and counts everywhere. */
  folder: string | null
  /** `offered`: it waits for the user's yes, and no model gets it until then. */
  state: 'kept' | 'offered'
  /** Offered in place of this one, which goes when the user says yes. */
  insteadOf?: number
  /** Only this bot knows it. Missing: it is shared. */
  bot?: string
  by: 'user' | 'ai'
  /** The chat it comes from, as long as that one exists. */
  from: { id: string; title: string } | null
  /** Models that run elsewhere may get it, because one of them was told it, or because the user mostly works with such a model. `Settings.remembersElsewhere` gives them all. */
  away: boolean
  at: string
}
/** The longest one, in letters. */
export const FACT_LENGTH = 300

export interface MemoryApi {
  /** All of them, the newest first, offered ones too. */
  'memory.list': { in: void; out: Fact[] }
  /** `bot`: taught to this one. */
  'memory.add': { in: { text: string; folder?: string | null; bot?: string }; out: Fact }
  /** `away` says whether models elsewhere may get this one. */
  'memory.change': { in: { id: number; text?: string; folder?: string | null; away?: boolean }; out: Fact }
  /** The yes to an offered one. */
  'memory.keep': { in: { id: number }; out: Fact }
  /** Gone for good, also as the no to an offered one. What was said in the chats stays there. */
  'memory.forget': { in: { ids: number[] }; out: void }
  /** Takes the last one back, for about a minute. Everything about the entry is as it was. */
  'memory.back': { in: { ids: number[] }; out: void }
}
/** The whole list after each change. */
export interface MemoryPush { memory: Fact[] }
