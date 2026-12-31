import type { ChatFile } from './files.ts'
/** What happened between two days, only counted and read from what the app has. No model writes any of it. */
/** In the order of a report: what counts most stands first. */
export const LOOK_KINDS = ['followed', 'commits', 'files', 'chats', 'research', 'dates', 'notes', 'pictures', 'jobs', 'models'] as const
export type LookKind = (typeof LOOK_KINDS)[number]
export interface LookFact {
  at: string
  title: string
  /** One more line, such as the first question or who wrote a commit. */
  text?: string
  /** The last answer, in one line. */
  answer?: string
  /** Where it comes from. */
  sessionId?: string
  path?: string
  noteId?: string
  /** The picture itself, to be shown. */
  fileId?: string
  /** The project it belongs to. */
  folder?: string
  /** What was done of a followed thing in these days. */
  points?: string[]
  numbers?: { messages?: number; seconds?: number; tokens?: number; points?: number }
}
export interface LookGroup { kind: LookKind; entries: LookFact[]; /** How many more there are than are listed. */ more: number }
export interface Lookback {
  /** The two days, both counted. */
  from: string
  to: string
  /** Counted over all, also over what is not listed. */
  numbers: Record<'chats' | 'messages' | 'seconds' | 'files' | 'commits' | 'notes' | 'research' | 'pictures' | 'dates' | 'finished' | 'runs' | 'tokens', number>
  /** How much came up on each day, for every day between the two. */
  days: Record<string, Partial<Record<LookKind, number>>>
  /** Only those with something in them. */
  groups: LookGroup[]
  /** What could not be read. */
  problems: string[]
}
export const LOOKBACK_LIMITS = { days: 400, entries: 200 } as const
/** What a report should hold. */
export interface LookWish {
  from: string
  to: string
  /** Without one, the days are the title. */
  title?: string
  /** Own words above everything. */
  words?: string
  kinds: LookKind[]
  /** Entries that stay out, by the `data-key` they have on the page. */
  without?: string[]
}
/** A page as it will be printed. `body` stands in an element with the class `paper`. Whatever is in it was made safe. */
export interface LookPage { title: string; style: string; body: string; /** What there is in these days, also what is not wished for. */ has: { kind: LookKind; n: number }[] }
export interface LookbackApi {
  /** `from` and `to` as 2026-12-29. Chats that are not kept are never in it. */
  'lookback.facts': { in: { from: string; to: string }; out: Lookback }
  'lookback.page': { in: LookWish; out: LookPage }
  /** The report as a file that waits to be saved. It is cleared away after two days. */
  'lookback.paper': { in: LookWish & { as: 'pdf' | 'docx' }; out: ChatFile }
}
