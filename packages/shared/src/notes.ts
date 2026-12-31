import type { ChatFile } from './files.ts'

/** Pages of the user's own, outside of any chat. The AI may offer a change, and only the user takes it. */
export const NOTE_LIMITS = { most: 1_000, letters: 200_000, ask: 4_000, past: 50, find: 200 } as const
export interface NoteLine {
  id: string
  /** The first line with words. Empty when there is none. */
  title: string
  /** How it goes on after that. */
  start: string
  at: string
  changed: string
  letters: number
  pinned?: true
  /** An offer of the AI waits in it. */
  offer?: true
}
/** One place an offer would change. Lines, because each paragraph of a note is one. */
export interface NotePiece {
  id: string
  /** The line of the note as it is now, from 1. Without `was` the new lines come in front of it. */
  line: number
  was: string[]
  now: string[]
  /** The user changed the same place since, so it can't be taken any more. */
  clash?: true
}
export interface NoteOffer {
  /** What the user asked for. */
  ask: string
  /** Who wrote it. */
  name: string
  at: string
  pieces: NotePiece[]
}
export interface UserNote extends NoteLine {
  text: string
  /** Stands for this text. Whoever writes a new one says which one they had. */
  mark: string
  offered?: NoteOffer
  /** The AI works on it right now. */
  working?: true
  /** The chat it came from, while it is still there. */
  from?: { sessionId: string; title: string }
}
/** How a note was before. `why`: what was about to happen to it. */
export interface NotePast { n: number; at: string; why: 'written' | 'offer' | 'back'; letters: number; start: string }
export interface NotesApi {
  'notes.list': { in: void; out: NoteLine[] }
  'notes.get': { in: { id: string }; out: UserNote }
  /** Without `id` a new one. With it `mark` is needed, so nothing that was written elsewhere meanwhile is lost. */
  'notes.write': { in: { id?: string; text: string; mark?: string }; out: UserNote }
  'notes.pin': { in: { id: string; pinned: boolean }; out: NoteLine }
  /** `piece`: where the words stand. The newest first. */
  'notes.find': { in: { text: string }; out: { id: string; title: string; line: number; piece: string }[] }
  'notes.past': { in: { id: string }; out: NotePast[] }
  'notes.old': { in: { id: string; n: number }; out: { text: string } }
  /** Back to an earlier state. How it is now is kept first. */
  'notes.restore': { in: { id: string; n: number; mark: string }; out: UserNote }
  /** Deletes it with all its earlier states. */
  'notes.remove': { in: { id: string }; out: void }
  /** Only for ten minutes, and only while the app runs. */
  'notes.back': { in: { id: string }; out: UserNote }
  /** Keeps an answer as a new note, or puts it at the end of one. */
  'notes.from': { in: { sessionId: string; messageId: string; id?: string }; out: UserNote }
  /** The note as a file that waits beside the field of this chat. It goes with the next message. */
  'notes.file': { in: { id: string; sessionId: string }; out: ChatFile }
  /** Who can help. `away`: the note goes to another computer then. */
  'notes.models': { in: void; out: { modelId: string; name: string; away?: true; /** Best at first. */ first?: true }[] }
  /** Asks for a change. `part`: only this part of the text, in letters. Where both are the same, new words come there. The answer waits as an offer. */
  'notes.help': { in: { id: string; mark: string; ask: string; modelId: string; part?: { from: number; to: number } }; out: void }
  'notes.stop': { in: { id: string }; out: void }
  /** Without `piece` everything that still fits. */
  'notes.take': { in: { id: string; piece?: string }; out: UserNote }
  'notes.leave': { in: { id: string; piece?: string }; out: UserNote }
}
export interface NotesPush {
  notes: NoteLine[]
  /** `letters`: so many are written. The end comes without it, and with `why` when it didn't work. */
  'notes.help': { id: string; letters?: number; why?: string }
}
