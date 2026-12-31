/** People who work on one project, each with their own computer and AI. Their apps exchange cards through the Git place the project already has. */

export type TeamRole = 'owner' | 'member' | 'viewer'
/** Something other code relies on: an address of an API, a table, a type others import. */
export interface SharedPart { kind: 'endpoint' | 'table' | 'type' | 'other'; name: string; how: 'changes' | 'uses'; /** What will be different. */ change?: string }
export interface TeamCard {
  id: string
  goal: string
  /** From the top of the project. */
  files: string[]
  parts: SharedPart[]
  state: 'working' | 'resting' | 'done'
  /** Which AI works on it, in words. */
  ai: string
  at: string
  /** A copy of the changed files is at the Git place. */
  code: boolean
  /** The conversation, because its owner shared it. */
  chat: boolean
}
export interface TeamPerson {
  id: string
  name: string
  role: TeamRole
  me: boolean
  /** Last sign of their app. */
  at: string
  cards: TeamCard[]
}
/** area: near each other. file: the same file. part: the same shared part, so the work stops until both agree. */
export type ClashKind = 'area' | 'file' | 'part'
export interface TeamProposal { id: string; from: string; mine: boolean; text: string; agreed: { me: boolean; them: boolean } }
export interface TeamClash {
  key: string
  kind: ClashKind
  /** The session here. */
  sessionId: string
  person: string
  card: { id: string; goal: string }
  /** Files, folders or shared parts, in words. */
  about: string[]
  proposals: TeamProposal[]
  /** Nothing more to do: both agreed, or the user went on. */
  settled: 'agreed' | 'went-on' | null
  /** The other side went on without an agreement. */
  theyWentOn: boolean
}
export interface TrialMerge {
  person: string
  card: string
  goal: string
  /** The session here whose files were merged with theirs. */
  sessionId: string
  /** clean: git can merge it. That doesn't mean it works. */
  state: 'clean' | 'clash' | 'failed'
  files: string[]
  why?: string
  at: string
  tests: { state: 'running' | 'passed' | 'failed'; command: string; output: string; at: string } | null
}
export interface TeamView {
  folder: string
  /** null: this project has no team here yet. */
  team: {
    id: string; name: string; role: TeamRole
    /** The owner removed this computer. */
    removed: boolean
    /** Which session here a card belongs to. */
    mine: { card: string; sessionId: string }[]
    people: TeamPerson[]; clashes: TeamClash[]; trials: TrialMerge[]
    code: boolean
    /** Changed files that stayed here, because they may hold keys, are too large, or git ignores them. */
    kept: string[]
    /** Why the changed files could not be shared. The cards travel without them. */
    codeProblem: string | null
    command: string | null
    sync: { at: string | null; problem: string | null; busy: boolean }
  } | null
  /** Why no team is possible in this folder. */
  problem: string | null
  /** The Git place, without sign-in. */
  places: { name: string; address: string }[]
  branch: string | null
  /** The branch everybody starts from. Working on it directly gets in the way of others. */
  main: string | null
  suggested: { name: string; command: string | null }
}
export interface TeamInvitation { team: string; from: string; role: 'member' | 'viewer'; until: string }
export interface SharedChat { goal: string; from: string; lines: { who: 'person' | 'ai'; text: string }[] }

export interface TeamApi {
  'team.look': { in: { folder: string }; out: TeamView }
  /** Both send the user's name and cards to the Git place from then on, and with `code` also the files the AI changed. */
  'team.start': { in: { folder: string; team: string; name: string; place: string; code: boolean }; out: TeamView }
  'team.join': { in: { folder: string; link: string; name: string; place: string; code: boolean }; out: TeamView }
  'team.read': { in: { link: string }; out: TeamInvitation }
  'team.invite': { in: { folder: string; role: 'member' | 'viewer' }; out: { link: string; until: string } }
  /** `anyway` also leaves when the Git place can't be reached. Then the last card stays there. */
  'team.leave': { in: { folder: string; anyway?: boolean }; out: TeamView }
  /** null removes the person, and the link they came with stops working. */
  'team.role': { in: { folder: string; person: string; role: 'member' | 'viewer' | null }; out: TeamView }
  'team.sync': { in: { folder: string }; out: TeamView }
  'team.set': { in: { folder: string; code?: boolean; command?: string }; out: TeamView }
  'team.agree': { in: { sessionId: string; proposal: string }; out: TeamView }
  /** Goes on without an agreement. The other side sees it. */
  'team.goOn': { in: { sessionId: string; key: string }; out: TeamView }
  /** Runs the user's own test command on the merged copy. It holds a teammate's code. */
  'team.test': { in: { folder: string; card: string; sessionId: string; command: string }; out: TeamView }
  'team.test.stop': { in: { folder: string }; out: TeamView }
  /** This piece of work is over: the card says so, and its code and conversation go away at the Git place. */
  'team.finish': { in: { sessionId: string }; out: TeamView }
  'team.share': { in: { sessionId: string; on: boolean }; out: TeamView }
  'team.chat': { in: { folder: string; person: string; card: string }; out: SharedChat }
  /** An own branch in the user's project, with the changes made so far. */
  'team.branch': { in: { folder: string; name: string }; out: TeamView }
}
/** What the AI reads when a shared part stops it. The window finds the place by it. */
export const TEAM_STOP = 'Your work stops here'
export interface TeamPush { team: TeamView }
