import type { PermissionLevel } from './events.ts'
import type { Effort } from './models.ts'
import type { NewsItem } from './news.ts'

/** What a bot may be given. Everything else, such as its own memory of a chat, it always has. */
export const BOT_TOOLS = ['web', 'day', 'work', 'schedules', 'chats', 'services', 'notes'] as const
export type BotTool = (typeof BOT_TOOLS)[number]
export const BOT_LIMITS = { bots: 100, name: 40, line: 160, words: 400, letters: 4_000 } as const
/** How a bot may see what the user works on: only which program and window are in front, or also one small picture of that window. */
export type Glance = 'names' | 'picture'
/** One entry of what a bot noted: from when to when, which program, and its window's title or a sentence. */
export interface Seen { id: string; from: string; to: string; program: string; words: string }
/** The one that is always there. */
export const FIRST_BOT = 'first'
export interface BotInput {
  name: string
  /** One line about itself. */
  line: string
  /** How it speaks, as Markdown. It changes nothing about what it may do. Empty for the first one: as the app wrote it. */
  character: string
  /** null: the app picks one for each task. */
  modelId: string | null
  /** null: as usual. */
  effort: Effort | null
  /** How fast its voice speaks, 0.7 to 1.4. null: as set for all talks. */
  speed: number | null
  /** Installed fixed voice. Null or absent uses the voice selected for all talks. */
  voiceId?: string | null
  tools: BotTool[]
  /** `own`: it keeps things only for itself, and knows nothing of the shared memory. */
  memory: 'shared' | 'own'
  /** The most a chat with it may ever do alone. */
  permission: PermissionLevel
  /** Its schedules begin nothing between these times. null: always. */
  quiet: { from: string; to: string } | null
  /** Ids of connected services it may read when it works by itself. It never sends or changes anything there on its own. */
  reads: string[]
  /** Missing or null: it never looks at the screen. */
  screen?: Glance | null
  /** Programs it never notes, whatever else holds. */
  never?: string[]
}
export interface Bot extends BotInput {
  id: string
  on: boolean
  /** It came from a file and nobody has turned it on yet. */
  loaded?: true
  /** The first one speaks in words of the user's own, not in one of the two ways of the settings. */
  own?: true
  /** Changes with its words. */
  mark: string
}
export const LEVELS: readonly PermissionLevel[] = ['read-only', 'ask-always', 'ask-risky', 'free-in-folder']
/** The one that allows less. */
export const lower = (a: PermissionLevel, b: PermissionLevel): PermissionLevel => (LEVELS.indexOf(a) <= LEVELS.indexOf(b) ? a : b)

/** Something a bot has ready: what the user would say, and what pressing it does. */
export interface Ready {
  id: string
  title: string
  says?: string
  /** Words that go to the bot, or a place in the app. */
  does: { words: string } | { go: NewsItem['go'] }
  /** The bot wrote it itself, in a quiet moment. */
  own?: true
}
export interface BotsApi {
  /** At most five, the most urgent first. Empty when there is nothing. */
  'bots.ready': { in: { botId: string }; out: Ready[] }
  'bots.list': { in: void; out: Bot[] }
  'bots.add': { in: BotInput; out: Bot }
  'bots.change': { in: { id: string } & Partial<BotInput>; out: Bot }
  /** A second one like it, off at first. */
  'bots.copy': { in: { id: string }; out: Bot }
  /** `mark` is what the user saw. One from a file is only turned on with it. */
  'bots.turn': { in: { id: string; on: boolean; mark: string }; out: Bot }
  /** Its chats stay, and go on with the first one. Its own memory and its schedules go with it. */
  'bots.remove': { in: { id: string }; out: void }
  /** Name, line and character as one Markdown file. No model, no tools, no rights. `with`: its assistants too, without keys, folders, commands, sheets and models. */
  'bots.save': { in: { id: string; path: string; with?: boolean }; out: void }
  /** What it noted, the newest first, whether it looks now, and why not. The three of `bots.screen` work at the computer only. */
  'bots.screen.get': { in: { botId: string }; out: { entries: Seen[]; looks: boolean; why?: string; paused?: string } }
  /** For all bots. 0 minutes goes on. */
  'bots.screen.pause': { in: { minutes: number }; out: void }
  /** One entry, or all. */
  'bots.screen.forget': { in: { botId: string; id?: string }; out: void }
  /** It is off, may only look, has no tools and a memory of its own. */
  /** `with`: its assistants come too, all turned off. */
  'bots.load': { in: { path: string; with?: boolean }; out: Bot }
}
export interface BotsPush {
  bots: Bot[]
  /** Something of what was noted changed. null: for all, such as a pause. */
  'bots.screen': { botId: string | null }
  /** One short message for a bot on the screen, out of the news that are told. */
  'bots.bubble': { botId: string; text: string }
}
