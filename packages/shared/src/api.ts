import type { GoPush } from './goto.ts'
import type { AskAnswer } from './ask.ts'
import type { BotInput, BotsApi, BotsPush } from './bots.ts'
import type { FollowApi, FollowPush } from './follow.ts'
import type { LookbackApi } from './lookback.ts'
import type { NewsApi, NewsPush } from './news.ts'
import type { AskedApi, AskedPush } from './asked.ts'
import type { SteerApi, SteerPush } from './steer.ts'
import type { DidApi } from './did.ts'
import type { RewriteApi, RewritePush } from './rewrite.ts'
import type { MineApi } from './mine.ts'
import type { ListenApi, ListenPush } from './listen.ts'
import type { RehearseApi, RehearsePush } from './rehearse.ts'
import type { ExamApi, ExamPush } from './exam.ts'
import type { AccountsApi, AccountsPush } from './accounts.ts'
import type { CardArea, CardState } from './card.ts'
import type { Auto, AutoCloud, Learned } from './auto.ts'
import type { Hardware } from './hardware.ts'
import type { AddEngineResult, EngineBuild, EngineUpdate, EngineUpdates, InstalledEngine, InstalledModel, ModelSpec, Effort } from './models.ts'
import type { EngineRace, Fit, LockGrid, Patience, Suggestion, ThinkSeconds, Tuning } from './tuning.ts'
import type { GroupsApi } from './groups.ts'
import type { ConnectorApi, ConnectorPush, Roles } from './connector.ts'
import type { ShopApi, ShopPush } from './shop.ts'
import type { TalkApi, TalkPush } from './talk.ts'
import type { SetupApi } from './setup.ts'
import type { VoiceApi, VoicePush } from './voice.ts'
import type { ControlApi, ControlPush } from './control.ts'
import type { Running, RunsApi } from './runs.ts'
import type { PlanApi, PlanPush } from './plan.ts'
import type { ProjectApi } from './project.ts'
import type { ChatFile, FilesApi, FilesPush } from './files.ts'
import type { PhoneApi, PhonePush, OwnerProof, PocketApi } from './phone.ts'
import type { TeamApi, TeamPush } from './team.ts'
import type { ServicesApi, ServicesPush } from './services.ts'
import type { LiveApi, LivePush } from './live.ts'
import type { SideApi, SidePush } from './side-parts.ts'
import type { HereApi, HerePush } from './here.ts'
import type { WebApi, WebPush } from './web.ts'
import type { Half, MixApi, PairInput } from './mix.ts'
import type { MemoryApi, MemoryPush, Remembering } from './memory.ts'
import type { ResearchApi, ResearchSize } from './research.ts'
import type { ScheduleApi, ScheduleInput, SchedulePush } from './schedule.ts'
import type { OwnLook, Theme, Wall, WallApi } from './theme.ts'
import type { BetterPush, LookApi, MeasureApi, ProfilesApi, ProfilesPush, TrialApi } from './better.ts'
import type { WorkApi, WorkPush } from './work.ts'
import type { TipsApi } from './tips.ts'
import type { Until, UntilApi } from './until.ts'
import type { ChatsApi } from './chats.ts'
import type { WholeApi } from './whole.ts'
import type { BothApi, BothPush } from './both.ts'
import type { CollectionsApi, CollectionsPush } from './collections.ts'
import type { LocalApi, LocalPush } from './local.ts'
import type { DayApi, DayPush } from './day.ts'
import type { MoreApi, MorePush } from './more.ts'
import type { MadeApi } from './made.ts'
import type { KeptApi, KeptPush } from './kept.ts'
import type { NightApi, NightPush } from './night.ts'
import type { TriesApi, TriesPush } from './tries.ts'
import type { PromptsApi, PromptsPush } from './prompts.ts'
import type { ChangesApi, ChangesPush } from './changes.ts'
import type { HistoryApi } from './history.ts'
import type { ConflictsApi } from './conflicts.ts'
import type { TodosApi } from './todos.ts'
import type { TestsApi } from './tests.ts'
import type { UsesApi } from './uses.ts'
import type { LeftApi } from './left.ts'
import type { DrawApi, DrawPush } from './draw.ts'
import type { NotesApi, NotesPush } from './notes.ts'
import type { FindApi } from './find.ts'
import type { RemoteApi } from './remote.ts'
import type { AppEvent, ContextUse, Decision, FileChange, Message, PermissionLevel, Session, SessionKind } from './events.ts'

export type Level = 'vibe' | 'between' | 'advanced'
export type ScreenOn = 'plugged' | 'always' | 'never'
export type Character = 'adviser' | 'plain'
export interface Settings {
  /** null until the first launch is finished. */
  level: Level | null
  patience: Patience
  overload: boolean
  modelsFolder: string
  /** Where a work session without a folder saves files from pages. */
  downloadsFolder: string
  mainModelId: string | null
  /** Looks things up for the main model in work sessions, when both can run at the same time. */
  smallModelId: string | null
  /** The installed engine that runs the models. null takes the one for this computer. It changes with a profile or a trial, not with `settings.set`. */
  engineId: string | null
  engineUpdates: EngineUpdates
  /** The user's own values per installed model. Missing keys follow the tuner. */
  tuning: Record<string, Partial<Tuning>>
  /** Stop the engine after this many idle minutes, so RAM and card are free again. 0 = never. */
  unloadAfterMinutes: number
  roles: Roles
  /** What a work session may do when nobody has worked in its folder yet. null goes by the level. */
  asks: { work: PermissionLevel | null }
  /** The browser the AI works in. null takes the first one found. */
  browserId: string | null
  /** The most the app may spend on cloud models in a month. null = no limit. */
  monthlyBudgetUsd: number | null
  /** Whether Auto may ask a model in the cloud when nothing here is good enough. */
  autoCloud: AutoCloud
  /** The most that Auto may spend there by itself in one session, in dollars. */
  autoLimitUsd: number
  /** The models Auto may ask there, the first one first. Empty: the strongest Claude that is connected. */
  autoModels: string[]
  /** It learns from answers which thinking suits which work. Numbers only, on this computer. */
  learns: boolean
  /** And it tries small tasks of its own when nobody needs the computer. */
  tries: boolean
  /** Work that several things were asked for is held against them when it is done. Only with a model on this computer. */
  checks: boolean
  /** Models may search the web. Off means the tools for it aren't there in any session. */
  web: boolean
  /** What the AI keeps across all chats. */
  remembers: Remembering
  /** Models that run elsewhere get all of it. Off: only what one of them was told. */
  remembersElsewhere: boolean
  /** How it sounds in chats. Work in a folder stays short and factual. */
  character: Character
  /** Of the window, and the one language in which a model on this computer answers. */
  language: 'en' | 'de' | 'fr'
  /** Closing the window doesn't end the app, so schedules and the phone go on. */
  stayOpen: boolean
  /** Which profile the program begins with, when there are two or more: it asks, it goes on with the last one, or always the one with this id. */
  beginWith: 'ask' | 'last' | (string & {})
  /** The longest a model may think before it has to answer, in seconds. */
  thinkSeconds: ThinkSeconds
  /** Keeps the screen on while a model works on this computer. Many laptops slow the graphics card down as soon as the screen goes off. */
  screenOn: ScreenOn
  /** Colours, ground, and what stands behind the chats. */
  theme: Theme
  /** Looks the user kept, the newest first. */
  looks: OwnLook[]
  /** Tips under a new chat. Missing: on. */
  tips?: boolean
}
export interface Download {
  id: string
  label: string
  kind: 'model' | 'engine'
  /** `cancelled` is sent once, as the last word about a download that is gone. */
  state: 'waiting' | 'running' | 'paused' | 'checking' | 'done' | 'failed' | 'cancelled'
  bytes: number
  totalBytes: number
  bytesPerSecond: number
  /** This model waits for the confirmed engine download. */
  after?: string
  error?: string
}
export interface EngineStatus {
  state: 'stopped' | 'starting' | 'ready' | 'answering' | 'failed'
  modelId: string | null
  contextTokens: number | null
  backend: string | null
  fit: Fit | null
  error?: string
  /** The computer is short of memory. `goesOn`: the user allowed the model to carry on. Otherwise the app stops it when it gets worse. */
  low?: { goesOn: boolean } | null
  /** The card's temperature while a model runs on it. `watched` is false when it can't be read, so the app can't stop on heat. */
  heat?: { watched: boolean; /** Above the limit right now. */ hot: boolean; /** In degrees Celsius. */ limit: number; from: 'card' | 'default' } | null
}
/** What a step back left: the words of the message it went to, and what happened to the files. */
export interface Rewound { text: string; files: ChatFile[]; restored: string[]; left: { path: string; why: string }[] }
export interface Meter { ramTotal: number; ramFree: number; engineRam: number; vramUsed: number | null; /** In degrees Celsius, only while a model runs on the card. */ cardHeat?: number | null }

/** A terminal of the user. The agent's own commands don't run in it, see `Running`. */
export interface Terminal { id: string; folder: string; title: string; state: 'open' | 'closed'; exitCode: number | null }

/** Requests the window (or a phone) can make. One name, one input, one output. */
export interface Api extends LiveApi, SideApi, HereApi, DrawApi, NotesApi, MoreApi, DayApi, LocalApi, CollectionsApi, BothApi, ChatsApi, WholeApi, KeptApi, NightApi, MadeApi, TriesApi, PromptsApi, ChangesApi, HistoryApi, ConflictsApi, TodosApi, TestsApi, UsesApi, LeftApi, FindApi, RemoteApi, UntilApi, VoiceApi, TalkApi, SetupApi, ConnectorApi, GroupsApi, ShopApi, ControlApi, RunsApi, PlanApi, ProjectApi, PhoneApi, FilesApi, TeamApi, WebApi, ResearchApi, ScheduleApi, MixApi, ProfilesApi, MeasureApi, TrialApi, LookApi, MemoryApi, AccountsApi, ExamApi, BotsApi, FollowApi, LookbackApi, NewsApi, AskedApi, SteerApi, DidApi, RewriteApi, MineApi, ListenApi, RehearseApi, ServicesApi, WallApi, WorkApi, TipsApi {
  'app.info': { in: void; out: { name: string; version: string; dataFolder: string } }
  'settings.get': { in: void; out: Settings }
  'settings.set': { in: Partial<Settings>; out: Settings }
  'hardware.get': { in: { fresh?: boolean } | void; out: Hardware }
  'catalog.list': { in: void; out: ModelSpec[] }
  'models.installed': { in: void; out: InstalledModel[] }
  'models.library': { in: void; out: InstalledModel[] }
  'models.tryChat': { in: { id: string }; out: InstalledModel }
  /** Adds GGUF files or folders the user already has. Files are never moved or changed. */
  'models.add': { in: { path: string }; out: InstalledModel[] }
  'models.remove': { in: { id: string; deleteFiles: boolean }; out: void }
  'engines.available': { in: void; out: { best: EngineBuild | null; all: EngineBuild[]; installed: InstalledEngine[] } }
  'engines.updates': { in: void; out: EngineUpdate[] }
  'engines.update': { in: { id: string; version: string }; out: Download }
  'engines.back': { in: { id: string }; out: void }
  'engines.races': { in: void; out: EngineRace[] }
  'engines.race': { in: { modelId: string }; out: EngineRace }
  'engines.told': { in: { modelId: string }; out: void }
  'engines.add': { in: { folder: string } | { address: string; page?: number } | { asset: string } | { confirm: string } | { use: string; modelId?: string }; out: AddEngineResult }
  'downloads.list': { in: void; out: Download[] }
  'downloads.start': { in: { modelId?: string; engineId?: string; /** One size of a model from the search, with the confirmed version of both files when an engine is needed. */ shop?: { repo: string; option: string; engineId?: string; revision?: string } }; out: Download }
  'downloads.pause': { in: { id: string }; out: void }
  'downloads.resume': { in: { id: string }; out: void }
  'downloads.cancel': { in: { id: string }; out: void }
  /** The strong model that suits this computer and isn't there yet, once a model is there. null: none, or the user said "not now". With `explain` the model that is there says in its own words what it would bring. */
  'strong.offer': { in: { explain?: boolean }; out: { modelId: string; name: string; bytes: number; text: string } | null }
  'strong.later': { in: void; out: void }
  'cards.get': { in: void; out: CardState }
  'cards.sections': { in: { modelId: string }; out: { area: CardArea; minutes: number; says: string }[] }
  'cards.test': { in: { modelId: string; areas: CardArea[] }; out: void }
  'cards.stop': { in: void; out: void }
  'cards.grade': { in: { sessionId: string; stars: 1 | 2 | 3 | 4 | 5 }; out: void }
  'cards.forget': { in: { modelId?: string }; out: void }
  'learned.get': { in: void; out: Learned }
  'learned.forget': { in: void; out: Learned }
  /** After a fault of the graphics card or the hardware. */
  'learned.again': { in: void; out: Learned }
  'tuning.suggest': { in: { patience: Patience }; out: Suggestion[] }
  'tuning.fit': { in: { modelId: string; contextTokens?: number; effort?: Effort }; out: Fit }
  'tuning.locks': { in: { modelId: string }; out: LockGrid }
  'engine.status': { in: void; out: EngineStatus }
  'engine.start': { in: { modelId: string; contextTokens?: number }; out: EngineStatus }
  'engine.stop': { in: void; out: EngineStatus }
  /** Low memory doesn't stop this model any more, until it is unloaded. */
  'engine.carryOn': { in: { modelId: string }; out: EngineStatus }
  'engine.measure': { in: { modelId: string }; out: Fit }
  'sessions.list': { in: void; out: Session[] }
  'sessions.create': { in: { kind: SessionKind; folder?: string; modelId?: string; /** Missing: the first one. */ botId?: string; /** Nothing of it is written down. Only for a chat, and only at the computer. */ unkept?: true }; out: Session }
  /** `kind: 'work'` turns a chat into one for work, with or without a folder. There is no way back. */
  'sessions.update': { in: { id: string; kind?: 'work'; /** Hands the chat to another bot, which goes on with the next message. */ botId?: string; title?: string; modelId?: string; effort?: Effort; contextTokens?: number; permission?: PermissionLevel; folder?: string | null; web?: boolean; /** Which connected services this chat may use. */ services?: string[]; /** Plan mode on or off. */ planning?: boolean; /** Choosing a model or an effort turns its Auto off. */ auto?: Partial<Auto>; /** Gives the session a pair or changes it. null: one model again. */ pair?: PairInput | null; /** A background of its own. null: the one of all chats. */ wall?: Wall | null }; out: Session }
  'sessions.delete': { in: { id: string }; out: void }
  'sessions.messages': { in: { id: string }; out: Message[] }
  /** With files the text may be empty. `to` sends this one message to that half of the pair. */
  'chat.send': { in: { sessionId: string; text: string; files?: string[]; to?: Half; /** Goes on until this check passes. */ until?: Until }; out: { messageId: string } }
  'chat.stop': { in: { sessionId: string }; out: void }
  /** Looks through titles and words of all sessions, newest first, 40 at most. Every word has to be in the title or in one message. `piece` is the place in the words, or empty when the title matches. */
  'sessions.search': { in: { text: string }; out: { id: string; piece: string }[] }
  /** Answers the last message of the user once more. The answer before it goes out of sight and out of the memory. `to` names the half of the pair that answers. */
  /** The user takes another model than Auto did. `stay`: for the rest of this session, else only for this task. Answers anew, or with the next message when the last answer already did something. */
  'auto.choose': { in: { sessionId: string; modelId: string; stay?: boolean }; out: { messageId: string | null } }
  'chat.again': { in: { sessionId: string; to?: Half }; out: { messageId: string } }
  /** The last message was answered more than once: this earlier answer counts from now on, `was` from the `versions` of the one that is there. */
  'chat.pick': { in: { sessionId: string; messageId: string; was: string }; out: void }
  /**
   * Goes back to an earlier place. With a message of the user, that message and all after it go; its words and files come back, to be written anew.
   * With an answer, all after the answer goes. `files: 'undo'` also takes back what the answers after it changed in the folder.
   */
  'sessions.rewind': { in: { id: string; messageId: string; files?: 'keep' | 'undo' }; out: Rewound }
  /** Brings back what the last rewind took away, as long as nothing new was written. */
  'sessions.return': { in: { id: string }; out: Message[] }
  /** Writes an earlier message anew and goes on from there. Its files go along, except those left out in `keep`. */
  'chat.edit': { in: { sessionId: string; messageId: string; text: string; /** Ids of the files that stay. Missing: all of them. */ keep?: string[]; files?: 'keep' | 'undo'; to?: Half }; out: { messageId: string } }
  /** A new session with a copy of everything up to this answer, or up to just before this message of the user. That message's words and files come back, to be sent there. */
  'sessions.fork': { in: { id: string; messageId: string }; out: { session: Session; text: string; files: ChatFile[] } }
  /** The model writes notes about the older part now, instead of when the window is full. Ends when they are written, or quietly when the user stops it with `chat.stop`. */
  'sessions.shorten': { in: { id: string }; out: void }
  /** A new session of the same kind that begins with notes about this one. Ends when it is there. A stop is an error, because there is no session then. */
  'sessions.fresh': { in: { id: string }; out: Session }
  /** The user's answer to a question of the agent. The note goes to the model when the answer is no. */
  /** The user's answers to a question with choices. Null leaves all of it to the AI. */
  'chat.choose': { in: { sessionId: string; callId: string; answers: AskAnswer[] | null }; out: void }
  'tools.answer': { in: { sessionId: string; callId: string; decision: Decision; note?: string; /** For `set_schedule`: what the user made of it before they agreed. */ schedule?: ScheduleInput; /** The same for `make_bot`. */ bot?: BotInput; /** The same for `start_research`. */ research?: { task: string; size: ResearchSize }; /** For a step in an account: the command as the user changed it. */ command?: string; /** This model does the step instead. Goes with a no. */ hand?: string }; out: void }
  /** What the window shows about a project folder. */
  'folders.look': { in: { folder: string }; out: { branch: string | null } }
  /** Commands the user allowed for good, per folder. */
  'permissions.list': { in: void; out: { folder: string; key: string }[] }
  'permissions.forget': { in: { folder: string; key: string }; out: void }
  /** null until the first answer of this session. */
  'sessions.context': { in: { id: string }; out: ContextUse | null }
  'changes.list': { in: { sessionId: string; messageId: string }; out: FileChange[] }
  'changes.undo': { in: { sessionId: string; messageId: string }; out: { restored: string[]; left: { path: string; why: string }[] } }
  /** Puts back what `changes.undo` took away, file by file, where nobody changed the file since. */
  'changes.redo': { in: { sessionId: string; messageId: string }; out: { restored: string[]; left: { path: string; why: string }[] } }
  'terminals.list': { in: void; out: Terminal[] }
  /** Without a folder it begins in the user's own one. */
  'terminals.open': { in: { folder?: string; columns: number; rows: number }; out: Terminal }
  'terminals.write': { in: { id: string; data: string }; out: void }
  'terminals.resize': { in: { id: string; columns: number; rows: number }; out: void }
  /** The recent output, to draw the terminal again after a reload of the window. */
  'terminals.read': { in: { id: string }; out: { data: string } }
  'terminals.close': { in: { id: string }; out: void }
}
export type Method = keyof Api

/** Things the service tells every connected window without being asked. */
export interface Push extends GoPush, SidePush, LivePush, HerePush, VoicePush, TalkPush, ConnectorPush, ControlPush, PhonePush, FilesPush, TeamPush, WebPush, SchedulePush, ProfilesPush, BetterPush, MemoryPush, AccountsPush, PlanPush, ExamPush, BotsPush, FollowPush, NewsPush, AskedPush, SteerPush, RewritePush, ListenPush, RehearsePush, ServicesPush, ShopPush, WorkPush, ChangesPush, PromptsPush, TriesPush, KeptPush, NightPush, BothPush, CollectionsPush, LocalPush, DayPush, MorePush, NotesPush, DrawPush {
  cards: CardState
  learned: Learned
  event: AppEvent
  /** `again`: the words so far are gone. `held`: they stay in view, while they are checked or written anew. The new answer comes whole, when it is done. */
  'answer.delta': { sessionId: string; messageId: string; text?: string; thinking?: string; again?: true; held?: 'checking' | 'anew'; /** How long the words and the thinking are with this piece in them, so what a chat already holds is not added twice. */ at?: number; thoughtAt?: number }
  context: ContextUse & { sessionId: string }
  /** Live output of a command the agent runs. */
  'tool.output': { sessionId: string; callId: string; text: string }
  'terminal.output': { id: string; data: string }
  /** A command of the AI that asks the user something, or one of its servers, as it is now. */
  run: Running
  terminals: Terminal[]
  'engines.races': EngineRace[]
  'engines.changed': { id: string; problem?: string }
  'models.chatCheck': { id: string; check: NonNullable<InstalledModel['chatCheck']> | null }
  download: Download
  engine: EngineStatus
  /** Changed here, or on the phone. */
  settings: Settings
  meter: Meter
  sessions: Session[]
}
export type Topic = keyof Push

export type ServerFrame = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string; /** Ask again with a proof of the owner. */ needs?: 'owner' } | { topic: Topic; data: unknown }
