/** What a bot follows: one thing the user works on, what was asked for it, and what of that is there. */
export type PointState = 'open' | 'there' | 'missing' | 'unsure' | 'done'
export interface FollowPoint {
  id: string
  /** Short, in the user's language. */
  text: string
  /** The exact words it comes from. */
  quote: string
  source: string | null
  state: PointState
  /** "Slide 4", "Page 2", "Line 120". */
  where?: string
  /** The exact words found there. */
  found?: string
  /** The user set it, so no check changes it. */
  own?: true
  at: string
}
export type FollowKind = 'mail' | 'event' | 'chat' | 'file' | 'note' | 'page' | 'words'
/** `asks`: the points come from it. `work`: what they are checked against. */
export type FollowRole = 'asks' | 'work' | 'about'
export interface FollowSource {
  id: string
  kind: FollowKind
  title: string
  /** Session id, path or `chat:` and the id of a file of a chat, `service:thing`, note id, address. */
  ref: string
  by?: string
  at?: string
  role: FollowRole
  /** It changed since the last look. */
  changed?: true
  /** Its words were written with a model on this computer, so a model elsewhere doesn't get them. */
  here?: true
}
export interface Followed {
  id: string
  botId: string
  title: string
  /** Day or moment. */
  due: string | null
  state: 'asks' | 'on' | 'done'
  points: FollowPoint[]
  sources: FollowSource[]
  /** Where the user stopped, one line. */
  next: string
  /** What the bot said about it and why, the newest 20. */
  said: { at: string; text: string; why: string }[]
  quiet: boolean
  /** It writes only when something is due, because the user asked for less. */
  less?: boolean
  looked: string | null
  looking?: true
  /** A look nobody asked for waits for a quiet moment. */
  waits?: true
  /** Why the last look could not be done in full. */
  problem?: string
  /** The next appointment that belongs to it, as the calendar had it at the last glance. */
  coming?: { title: string; at: string }
  /** The bot asked what came out of this appointment and waits for the answer. */
  asked?: { meeting: string; at: string }
  createdAt: string
  updatedAt: string
}
export const FOLLOW_LIMITS = { bot: 60, points: 30, sources: 20, said: 20, title: 100, text: 300, quote: 500, words: 20_000 } as const

export interface FollowApi {
  'follow.list': { in: { botId?: string }; out: Followed[] }
  'follow.add': { in: { botId: string; title: string; due?: string | null; state?: Followed['state'] }; out: Followed }
  'follow.change': { in: { id: string; title?: string; due?: string | null; next?: string; quiet?: boolean; less?: boolean; state?: Followed['state']; botId?: string }; out: Followed }
  'follow.remove': { in: { id: string }; out: void }
  /** `text` is needed for `words`, and may stand for an appointment. For the others the app reads it itself. */
  'follow.source.add': { in: { id: string; kind: FollowKind; ref: string; title?: string; role?: FollowRole; text?: string }; out: Followed }
  'follow.source.remove': { in: { id: string; sourceId: string }; out: Followed }
  'follow.point.add': { in: { id: string; text: string; quote?: string; source?: string | null }; out: Followed }
  'follow.point.set': { in: { id: string; pointId: string; state?: PointState; text?: string }; out: Followed }
  'follow.point.remove': { in: { id: string; pointId: string }; out: Followed }
  /** Hands a chat over: its files and what it is about become sources, and it is looked at. */
  'follow.tell': { in: { sessionId: string; botId: string; id?: string; words?: string }; out: Followed }
  /** Compares now. It comes back at once with `looking`, and the push brings the rest. */
  'follow.look': { in: { id: string }; out: Followed }
  'follow.stop': { in: { id: string }; out: Followed }
  /** The words of a mail, an appointment or pasted text behind a followed thing, as they were kept. */
  'follow.source.read': { in: { id: string; sourceId: string }; out: { text: string } }
  /** What came out of an appointment, in the user's words. It comes back with what the bot noted. With a chat of that bot both stand there, and `says` is empty. */
  'follow.heard': { in: { id: string; words: string; sessionId?: string }; out: { says: string } }
  /** The chat to go on in, with the words and files to put into its box. Nothing is sent. */
  'follow.go': { in: { id: string }; out: { sessionId: string; words: string; files: string[] } }
}
export interface FollowPush {
  follow: Followed[]
  /** One message of a bot about what it follows. */
  'follow.news': { ids: string[]; botId: string; title: string; says: string; why: string }
}
