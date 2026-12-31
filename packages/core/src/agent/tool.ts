import type { StoreCard } from '@app/shared'
import type { ReadLive } from '../app/live.ts'
import type { BesideDesk } from '../app/beside.ts'
import type { z } from 'zod'
import type { Desk } from '../control/control.ts'
import type { Picture } from '../control/types.ts'
import type { FileDesk } from '../files/desk.ts'
import type { TeamDesk } from '../team/team.ts'
import type { WebDesk } from '../web/desk.ts'
import type { Verdict } from './command.ts'
import type { Wish } from './gate.ts'
import type { Place } from './place.ts'
import type { Shell } from './run.ts'
import type { RunDesk } from '../terminal/runs.ts'
import type { ResearchDesk } from '../research/research.ts'
import type { OwnDesk, ScheduleDesk } from '../schedule/desk.ts'
import type { Crew } from '../mix/tools.ts'
import type { AppDesk } from '../app/desk.ts'
import type { AccountBack } from '@app/shared'
import type { ServiceDesk } from '../connect/connect.ts'
import type { Hub, Plan } from '../github/hub.ts'
import type { WorkDesk } from '../work/desk.ts'

export interface Doing {
  place: Place
  /** The folder in which a command starts, as it was judged. */
  from?: string
  /** Takes the folder in which the command was at its end, null when it didn't say. */
  ended?(folder: string | null): void
  shell: Shell
  signal: AbortSignal
  /** The map of the project in few words, for under a list of its files. */
  overview?(): string
  /** Longest output the model may get back, in characters. */
  max: number
  /** What the model has seen of each file, so it never replaces a file it doesn't know. */
  seen: Map<string, string>
  say(text: string): void
  help(task: string, hard: boolean, say: (text: string) => void): Promise<string>
  /** Pages and programs, in sessions that use the computer. */
  desk?: Desk
  /** The pictures and documents of this chat. */
  files?: FileDesk
  storeCards?(cards: StoreCard[]): void
  /** The people who work on the same project. */
  team?: TeamDesk
  /** The web, when it is on in this session. */
  web?: WebDesk
  github?: Hub
  /** The user's accounts at other services that belong to this chat. */
  services?: ServiceDesk
  /** What stands beside the chat. */
  beside?: BesideDesk
  readLive?: ReadLive
  /** The message of the user that is being answered. */
  asked?: string
  /** What was noted from the screen for this bot, as words. */
  screenSeen?: (day?: string) => string
  /** How the user can take back what this call did in an account. */
  back?(b: AccountBack): void
  /** The user was asked about this very call and said yes. */
  agreedTo?: boolean
  /** This command runs code the app can't read through, so it runs without the user's sign-ins. */
  signedOut?: boolean
  /** The command is a check, so nothing in it may fail unseen. */
  strict?: boolean
  /** Commands the user can answer, and servers. */
  runs?: RunDesk
  /** The call that is running. */
  callId?: string
  /** Puts a picture next to what the model gets back. */
  picture?(p: Picture): void
  /** What the user allowed for good, for pages and programs. */
  always?: ReadonlySet<string>
  /** The tasks that run at set times. */
  schedules?: ScheduleDesk
  /** In a run of a schedule: what it may do about that one. */
  own?: OwnDesk
  /** Long reports, in chats. */
  research?: ResearchDesk
  /** The light half of a pair, for the strong one. */
  crew?: Crew
  /** The list of tasks the user sees. */
  work?: WorkDesk
  /** The app itself: this session, the others, and how things work. */
  app?: AppDesk
  /** What the user saw and agreed to, and what they put in its place first. */
  agreed?: unknown
  instead?: unknown
}
/** What a free tool is about to do, worked out before the user is asked. `show` is what they see, and what counts. */
export interface Settled { line: string; show?: unknown; /** Why they are asked. Without it nobody asks. */ why?: string; /** The question is the whole of it, so it is asked whatever this session may do. */ always?: true }
/** What using a page or a program would mean. `no` is a reason why it can't be done at all, whatever the user allows. */
export interface Judged { line: string; verdict: Verdict; no?: string }
export interface Tool {
  about: string
  input: z.ZodType
  /** What stands before the model until it calls this, when the whole input is only of use then. The answer to the first call says the rest. */
  front?: z.ZodType
  /** Puts what a model meant into the right form, before it is checked. */
  mend?(input: unknown): unknown
  /** Touches nothing on this computer except the files of the chat, so it needs no folder. */
  free?: boolean
  /** What the gate looks at. */
  wish(input: never): Omit<Wish, 'tool'>
  /** Tools for pages and programs look at the thing itself, right before it is used. */
  judge?(input: never, d: Required<Pick<Doing, 'desk' | 'always'>> & Pick<Doing, 'app'>): Promise<Judged>
  /** One line for the user. `name` writes a path as short as it can be: from the working folder, or whole when it is somewhere else. */
  line(input: never, name: (path: string) => string): string
  /** Tools that work out what they would do, with the same verdict as for a command. They look once more right before it happens. */
  plan?(input: never, d: Pick<Doing, 'web' | 'github' | 'services' | 'signal'> & { place: Place | null }): Promise<Plan>
  /** Free tools that change something the user should know about. */
  settle?(input: never, d: Pick<Doing, 'schedules' | 'research' | 'app' | 'services'>): Promise<Settled>
  /** Something the user has to see before they are asked. */
  before?(input: never, d: Required<Pick<Doing, 'desk' | 'always'>>): Promise<void>
  run(input: never, d: Doing): Promise<string>
}
type Of<S extends z.ZodType> = { about: string; front?: z.ZodType; mend?(input: unknown): unknown; free?: boolean; input: S; wish(i: z.infer<S>): Omit<Wish, 'tool'>; line(i: z.infer<S>, name: (path: string) => string): string; plan?(i: z.infer<S>, d: Pick<Doing, 'web' | 'github' | 'services' | 'signal'> & { place: Place | null }): Promise<Plan>; settle?(i: z.infer<S>, d: Pick<Doing, 'schedules' | 'research' | 'app' | 'services'>): Promise<Settled>; run(i: z.infer<S>, d: Doing): Promise<string> }
export const define = <S extends z.ZodType>(t: Of<S>): Tool => t as unknown as Tool
