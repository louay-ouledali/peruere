import type { StoreCard } from './chat-store.ts'
import type { Hit } from './mine.ts'
import type { AskAnswer } from './ask.ts'
import type { ChatsFrom } from './chats.ts'
import type { Until, UntilState } from './until.ts'
import type { Auto, AutoNote } from './auto.ts'
import type { AccountBack, AccountCard } from './accounts.ts'
import type { Cost } from './connector.ts'
import type { ChatFile } from './files.ts'
import type { Mix, MixPiece, Pair, Share } from './mix.ts'
import type { Effort } from './models.ts'
import type { PlanRun, RunTask } from './plan.ts'
import type { Research } from './research.ts'
import type { Wall } from './theme.ts'
import type { WebFound } from './web.ts'
import type { WorkNote } from './work.ts'

/** Everything that happens is one line in one log, written before it takes effect. The window, a phone and a restart after a crash all read the same log. */
/** What the app offers when the AI could not do something. */
export type Missing = { kind: 'install'; name: string } | { kind: 'connect'; id: 'web' | 'github'; name: string } | { kind: 'folder' } | { kind: 'browser' }
export type EventBody =
  | { type: 'session.created'; title: string; /** Read it with `kindOf`: old sessions have old names here. */ kind: SessionKind | 'code' | 'computer'; folder: string | null; modelId: string | null; schedule?: { id: string; title: string }; /** Who speaks here. Missing: the first one. */ botId?: string; /** It came out of a file, from another program or an earlier copy. */ brought?: { from: ChatsFrom; id: string }; /** Nothing of it is written down. This event itself never reaches the disk either. */ unkept?: true }
  | { type: 'session.renamed'; title: string; /** `words`: the app took the first words of the first message. `model`: the model named it. Missing: the user wrote it. */ by?: 'words' | 'model' }
  /** Only how it stands in the list. */
  | { type: 'session.marked'; pinned?: boolean; archived?: boolean; labels?: string[]; /** null: it belongs to none any more. */ collection?: string | null }
  | { type: 'session.deleted' }
  | { type: 'session.settings'; /** A chat became one for work. There is no way back. */ kind?: 'work'; /** Who goes on from here. null: the first one. */ botId?: string | null; modelId?: string | null; effort?: Effort; contextTokens?: number; permission?: PermissionLevel; folder?: string | null; web?: boolean; /** Ids of the services this chat may use. */ services?: string[]; auto?: Auto; /** null ends plan mode. */ planning?: Planning | null; /** null ends it: from then on the session has one model again. */ pair?: Pair | null; /** null: the background of all chats again. */ wall?: Wall | null }
  | { type: 'message.user'; messageId: string; text: string; from: 'window' | 'phone' | 'voice' | 'schedule' | 'chat'; files?: ChatFile[]; /** The map of the project as it was then, for the model. */ map?: string; /** The skills that are on, when that changed since the last message. '' when none is any more. */ skills?: string; /** Sent in plan mode: the plan lies in the folder, or as a file in the chat. */ plan?: 'folder' | 'chat'; /** Sent by the app itself, for this schedule. */ schedule?: { id: string; title: string }; /** Written by the AI of this other chat, and the user agreed. */ by?: { id: string; title: string }; /** The answer goes on until this check passes. */ until?: Until }
  /** The user saved the project as a commit, or went to another branch. */
  | { type: 'project.saved'; sha: string; title: string; files: number; /** It takes an earlier commit back, so the files are different now. */ back?: true }
  | { type: 'project.branch'; name: string; made?: true }
  /** The user took new commits in from the other place, such as GitHub. */
  | { type: 'project.newer'; commits: number }
  /** A merge, a rebase or the like that had stopped went to its end, or was given up. */
  | { type: 'project.ended'; what: 'merge' | 'rebase' | 'cherry-pick' | 'revert'; done: boolean }
  /** The user took lines of a file back, or the whole file, or brought them back again. `id` names it for the way back. `wrote`: they wrote in it themselves. */
  | { type: 'project.taken'; id: string; path: string; /** The other files that were changed in the same step. */ also?: string[]; before: string; after: string; of?: string; wrote?: true }
  /** How that stands. The newest one counts. */
  | { type: 'answer.until'; messageId: string; until: UntilState }
  | { type: 'answer.started'; messageId: string; modelId: string; effort: Effort; /** The name of the bot that speaks, as it was then. Missing: the first one. */ bot?: string; /** Takes the place of this earlier answer, which nobody sees any more: not the user, not the model, not the search. */ instead?: string; /** It is this earlier answer once more, which the user took back in place of a later one. */ was?: string; /** It is this task of a plan. */ task?: { title: string; path: string } }
  | { type: 'answer.done'; messageId: string; text: string; thinking: string; stats: AnswerStats; /** It came out of a file, so its numbers say nothing. */ brought?: true; /** The app ended it, not the model. */ ended?: Ended; /** The sources of a research report. */ web?: WebFound; /** Names, files, addresses and quotes in it that stand in nothing it read. */ unfound?: string[]; /** It gave up, and this would help. */ missing?: Missing; /** The app offered to look for a better option. */ betterOption?: true }
  | { type: 'answer.failed'; messageId: string; text: string; thinking?: string; error: string; /** The app stopped the model to protect the computer. */ halt?: Halt }
  | { type: 'answer.stopped'; messageId: string; text: string; thinking: string }
  /** The answer was read aloud and the person cut in. Only this much of it was heard, and the model knows no more of it. The chat still holds all of it. */
  | { type: 'answer.heard'; messageId: string; text: string }
  /** One turn of the model that ended with tool calls. The words and calls are kept exactly, so the conversation can be sent again the same way. */
  | { type: 'answer.step'; messageId: string; text: string; thinking: string; calls: { callId: string; tool: string; input: string }[]; stats: AnswerStats; /** Only in a session with a pair, for steps of the light one. */ by?: 'light'; /** It belongs to this piece of the plan. The model that speaks never sees these steps, only the report. */ piece?: string }
  /** The user wrote this while the answer was being worked on. The model knows it from its next step on. */
  | { type: 'message.added'; messageId: string; id: string; text: string }
  /** Who speaks in this answer and why. Comes right after `answer.started`, and once more when the light one goes on alone. Then the words so far are gone, and `modelId` is the light one. */
  | { type: 'answer.mixed'; messageId: string; modelId: string; mix: Omit<Mix, 'pieces'> }
  /** In a session with Auto: who answers now and why. Comes before the first word, and once more when the model or the thinking changes in the middle. Then the words so far are gone. */
  | { type: 'answer.auto'; messageId: string; modelId: string; effort: Effort; note: AutoNote }
  /** What the app tells a model next to a message of the user, and not in the instructions: those stay the same, so the engine can keep what it read. */
  | { type: 'note.told'; messageId: string; about: 'side' | 'services' | 'servers'; text: string }
  /** One piece of the plan as it is now. It takes the place of the one with the same id. */
  | { type: 'piece.changed'; messageId: string; piece: MixPiece }
  /** What the answer changed in the folder, all calls together. */
  | { type: 'answer.changed'; messageId: string; files: Omit<FileChange, 'diff'>[] }
  | { type: 'answer.undone'; messageId: string; restored: string[]; left: { path: string; why: string }[] }
  /** The user brought back what they had undone. */
  | { type: 'answer.redone'; messageId: string; restored: string[]; left: { path: string; why: string }[] }
  | { type: 'tool.asked'; callId: string; messageId: string; tool: string; input: unknown; risk: Risk; summary: string; why?: string; /** The session waits for the user's answer. */ needsYou?: boolean; /** What "always" would allow in this folder. Missing when it has to be asked every time. */ always?: string[]; /** It touches an account of the user. */ account?: AccountCard; /** The folder in which the command runs, when that isn't the top one. */ folder?: string }
  /** The files were saved before this call could change them. */
  | { type: 'tool.saved'; callId: string; before: string; after?: string }
  | { type: 'tool.answered'; callId: string; decision: Decision; by: 'user' | 'rule'; note?: string; /** To a question with choices, one for each. */ answers?: AskAnswer[] }
  | { type: 'tool.done'; callId: string; ok: boolean; output: string; /** A picture the model got to see with it. */ picture?: string; /** What it made for the user. */ files?: ChatFile[]; store?: StoreCard[]; /** What it found on the web, for the cards and the numbers. */ web?: WebFound; /** What it found in the user's own things, with their numbers. */ hits?: Hit[]; /** The session it began. */ session?: { id: string; title: string }; /** What it wrote down with `remember`, see `Fact`. */ fact?: number; /** The app held this step so that the model looks at it once more. */ held?: true; /** The folder in which the next command starts, from the top folder of the project. */ folder?: string; /** What was really done in an account, said by the app. */ did?: string; /** How the user can take it back. */ back?: AccountBack }
  /** The user took back what this call did in an account. */
  | { type: 'tool.back'; callId: string }
  /** The model's own notes about everything before this message and step. They take its place when the window is full, or when the model shortens its memory itself. */
  | { type: 'session.notes'; messageId: string; step: number; text: string; /** How many of the newest pieces stay word for word. */ kept: number; /** The model did it with `compact_memory`. The window wasn't full. */ asked?: true }
  /** The model begins to write notes because the user asked for it. Until `notes.ended` the session counts as answering. */
  | { type: 'notes.started'; for: 'shorten' | 'fresh' }
  | { type: 'notes.ended'; how: 'done' | 'stopped' | 'failed' }
  /** Notes the user asked for. They take the place of everything before this message of the user. */
  | { type: 'session.shortened'; messageId: string; text: string; stats: AnswerStats }
  /** Everything from this message of the user on is out of sight: for the user, the model and the search. It stays in the log until the session is deleted. */
  | { type: 'session.rewound'; messageId: string }
  /** The user took an earlier answer back. It stands right before this in the log, whole and in place of the one that was there. */
  | { type: 'answer.picked'; messageId: string }
  /** What the last `session.rewound` took away is back. Only possible until the next message. */
  | { type: 'session.returned' }
  /** Everything before this was copied from another session. */
  | { type: 'session.forked'; from: { id: string; title: string } }
  /** The first line of a session that goes on from another one: the model's notes about that one. */
  | { type: 'session.begun'; messageId: string; from: { id: string; title: string }; text: string; stats: AnswerStats; /** Quotes from files and pages were taken out, because only words may leave this computer. */ clean?: true; /** The rules of the user from there, word for word. */ rules?: string[] }
  /** How far a research is. Each one takes the place of the one before. Comes after `answer.started` of the message that will hold the report. */
  | { type: 'research.changed'; messageId: string; research: Research }
  /** A plan began, rests or is through. The one with another id before it no longer counts. */
  | { type: 'plan.run'; run: Omit<PlanRun, 'tasks'> }
  /** One task of this run as it is now. */
  | { type: 'plan.task'; run: string; task: RunTask }
  /** The list of tasks a model keeps for its own work, whole, as it is from now on. `messageId`: the answer it belongs to. `stops`: rest after the task that is being done. `gone`: the user put it away. */
  | { type: 'work.changed'; messageId: string; tasks: WorkNote[]; by: 'model' | 'user'; stops?: true; gone?: true }
export type AppEvent = EventBody & { seq: number; at: string; sessionId: string }

/**
 * chat: talking, questions, writing, searching the web, and long research. It touches nothing on this computer.
 * work: everything a chat can except research, and web pages, programs and downloads on this computer. With a folder also its files and commands.
 */
export type SessionKind = 'chat' | 'work'
/** Sessions and schedules from before there were two kinds hold `code` or `computer`. Both are work now. */
export const kindOf = (kind: string): SessionKind => (kind === 'chat' ? 'chat' : 'work')
export type PermissionLevel = 'read-only' | 'ask-always' | 'ask-risky' | 'free-in-folder'
export type Risk = 'read' | 'change' | 'risky'
export type Decision = 'once' | 'always' | 'no'

export interface FileChange {
  /** From the working folder, with forward slashes. */
  path: string
  kind: 'added' | 'changed' | 'deleted'
  addedLines: number
  removedLines: number
  /** Unified diff, or null for a file that isn't text or is too large to compare. */
  diff: string | null
}
export interface ToolCall {
  id: string
  tool: string
  input: unknown
  risk: Risk
  summary: string
  /** Why the app asks, in one sentence. */
  why?: string
  always?: string[]
  state: 'waiting' | 'asking' | 'running' | 'done' | 'failed' | 'refused' | 'stopped'
  output: string
  picture?: string
  web?: WebFound
  store?: StoreCard[]
  hits?: Hit[]
  /** The session it began, to be opened from here. */
  session?: { id: string; title: string }
  /** The `Fact` it wrote down. That one may be changed or gone by now. */
  fact?: number
  /** What the user said to `ask_user`, one for each question. */
  answers?: AskAnswer[]
  account?: AccountCard
  /** The folder in which the command runs, when that isn't the top one. */
  folder?: string
  held?: true
  did?: string
  /** How it can be taken back. `done`: it was. */
  back?: AccountBack & { done?: true }
}
/** What fills the window of a session, in tokens. */
export interface ContextUse { used: number; total: number; parts: { instructions: number; /** What it knows from other chats. */ memory: number; notes: number; chat: number; files: number; commands: number; /** Pages and windows it looked at. */ screens: number } }
export interface Step { text: string; thinking: string; calls: ToolCall[]; /** Done by the light one of a pair. */ by?: 'light'; /** The piece of the plan it belongs to, see `Mix.pieces`. */ piece?: string }

export interface AnswerStats {
  readTokens: number
  cachedTokens: number
  writtenTokens: number
  readPerSecond: number
  writePerSecond: number
  seconds: number
  /** Where the words went. Missing when the model ran on this computer. */
  sentTo?: string[]
  /** Which models of a group answered, such as 'gpt-oss-120b at Groq', in the order they came in. Missing without a group. */
  by?: string[]
  /** The screen was off while it ran. Many laptops are then ten times slower, so its speed and time say nothing about the model. */
  dark?: true
  /** It thought for too long, so the app ended that and asked for the answer. */
  hurried?: true
  /** Names of the files whose content went there too. */
  sentFiles?: string[]
  /** Services on the web that got the words of a search. Missing when nobody was asked. */
  webAsked?: string[]
  /** Sites a page or picture was fetched from. What was still kept from before is not in here. */
  webOpened?: string[]
  /** What it cost. null when a part of it has no known price. Missing when it cost nothing. */
  cost?: Cost | null
  /** Only in a session with a pair: which model did what. */
  shares?: Share[]
  /** What the strong one of the pair would have cost for the same calls, roughly. Missing when that can't be known. */
  strongAloneUsd?: number
}
/** Plan mode: the AI only looks, and writes this one file. `path` is null until it has written it, or when the session has no folder. */
export interface Planning { path: string | null }
export interface Session {
  id: string
  title: string
  kind: SessionKind
  folder: string | null
  modelId: string | null
  effort: Effort
  contextTokens: number
  permission: PermissionLevel
  /** The model may search the web here. Only counts while the setting `web` is on. */
  web: boolean
  /** The user's accounts at other services that this chat may use. Missing: none. */
  services?: string[]
  /** The light model next to `modelId`, and what may leave this computer. Missing: one model does everything. */
  pair?: Pair
  /** What the app picks by itself here. Missing: nothing, the user chose. Not used while there is a pair. */
  auto?: Auto
  planning?: Planning
  /** The background of this chat. Missing: the one of all chats. */
  wall?: Wall
  /** The user went back to an earlier place and can still have the rest again. */
  back?: true
  /** A schedule began it. That one may be gone by now. */
  schedule?: { id: string; title: string }
  /** Who speaks here, for the whole chat. Missing: the first one. */
  botId?: string
  pinned?: true
  /** Put away, so the list doesn't show it. The search still finds it. */
  archived?: true
  labels?: string[]
  collection?: string
  brought?: { from: ChatsFrom; id: string }
  /** It is only in memory and gone when the app closes. It has no files, no memory of the user, and no phone sees it. */
  unkept?: true
  createdAt: string
  updatedAt: string
  state: 'idle' | 'answering' | 'needs-you'
  /** The prompt is waiting for the app or the company server. */
  waits?: true
  /** How many requests are ahead at the company server. */
  before?: number
}
/** Why the app stopped a model by itself: hardly any memory left, or the card too hot for too long. */
export type Halt = 'memory' | 'heat'
/** `stuck`: it failed the same way again and again. `long`: it used all its steps. */
export type Ended = 'stuck' | 'long'
export interface Message {
  /** The words shown are the earlier ones, while they are checked or written anew. Only where the deltas arrive. */
  redoing?: 'checking' | 'anew'
  id: string
  role: 'user' | 'assistant'
  text: string
  thinking: string
  state: 'streaming' | 'done' | 'failed' | 'stopped'
  /** Read aloud in a talk, and cut off after this much of `text`. */
  heard?: string
  /** Sent with a message, or made for the user by an answer. */
  files?: ChatFile[]
  error?: string
  halt?: Halt
  modelId?: string
  /** The bot that wrote it, by its name then. Missing: the first one. */
  bot?: string
  effort?: Effort
  stats?: AnswerStats
  ended?: Ended
  /** The check the user set for this answer, and how it stands. On their own message: what they set. */
  until?: UntilState
  /** Names, files, addresses and quotes in the answer that stand in nothing it read. */
  unfound?: string[]
  /** It gave up, and this would help. Shown as a button. */
  missing?: Missing
  /** What the agent did before its last words. */
  steps?: Step[]
  /** What the user wrote meanwhile. It stands before the step with this number, from 0. */
  added?: { id: string; step: number; text: string }[]
  /** The same message was answered more than once. The first ids of all answers, in their order, and which one this is. */
  versions?: { ids: string[]; at: number }
  /** From this step on the model went on from these notes: the window was full, or with `asked` it shortened its memory itself. */
  notes?: { step: number; text: string; asked?: true }[]
  /** On a message of the user: from here on the model remembers every word. What came before it knows only from these notes, which the user asked for. */
  shortened?: { text: string; stats: AnswerStats }
  /** Only on the first message of a session that goes on from another one. `text` holds the notes about that session, which may be gone by now. */
  continues?: { id: string; title: string }
  /** Nobody wrote this message: the app sent it for this schedule. */
  schedule?: { id: string; title: string }
  /** The AI of this other chat wrote it. That one may be gone by now. */
  by?: { id: string; title: string }
  /** The last message that was copied from another session. That one may be gone by now. */
  forked?: { id: string; title: string }
  changes?: Omit<FileChange, 'diff'>[]
  undone?: { restored: string[]; left: { path: string; why: string }[] }
  /** Brought back after an Undo, and these files were left as they are. */
  back?: { left: { path: string; why: string }[] }
  /** This answer is one task of a plan. */
  task?: { title: string; path: string }
  /** This message is a research: its progress, and later its report. */
  research?: Research
  /** Why this model answered, when the app picked it. */
  auto?: AutoNote
  /** In a session with a pair: who answered, why, and the plan. `modelId` is the model that spoke. */
  mix?: Mix
  /** The sources of a research report. Other answers have them at their calls. */
  web?: WebFound
  at: string
}
