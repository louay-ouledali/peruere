import type { WebWeather } from './web.ts'

/** A calendar or a feed the user added by its address, or a calendar of a connected service. */
export interface DaySource {
  id: string
  kind: 'calendar' | 'feed'
  name: string
  /** Only the site. The whole address of a private calendar opens it, so it isn't shown again. */
  site: string
  /** When it was read last. */
  read?: string
  /** Why the newest try did not work. What was read before is still shown. */
  problem?: string
  /** A calendar of a connected service. It has no address here, and it is removed where the service is. */
  service?: true
}
export interface DayEvent {
  title: string
  at: string
  until?: string
  allDay?: boolean
  where?: string
  /** The name of its calendar. */
  from: string
}
export interface DayNews { title: string; address: string; from: string; at?: string }
/** What the app itself did or will do. */
export interface DayWork { sessionId?: string; title: string; at?: string }
/** One page for the day: dates, weather, headlines and the work of the app. No model writes it. */
export interface Day {
  /** Today, as 2026-12-29. */
  date: string
  sources: DaySource[]
  /** Today and the six days after it. */
  events: DayEvent[]
  news: DayNews[]
  /** The place the user chose for the weather. */
  place?: string
  weather?: Omit<WebWeather, 'n'>
  weatherProblem?: string
  /** Chats that wait for the user. */
  waits: DayWork[]
  /** Done since yesterday evening without the user: jobs of the night and schedules. */
  done: DayWork[]
  /** Schedules that still come today. */
  comes: DayWork[]
  /** Something is being read right now. The push brings it. */
  loading: boolean
}
export const DAY_LIMITS = { sources: 30, name: 60, place: 80 } as const
export interface DayApi {
  /** What is known. What is older than half an hour is read anew meanwhile, and with `fresh` everything. */
  'day.get': { in: { fresh?: boolean }; out: Day }
  /** The app sees by itself whether it is a calendar or a feed. Without a name it takes the one written in it. */
  'day.add': { in: { address: string; name?: string }; out: Day }
  'day.remove': { in: { id: string }; out: Day }
  /** The place for the weather. null: no weather. */
  'day.place': { in: { place: string | null }; out: Day }
  /** The page in words, to put into a message. Nothing is sent by this. */
  'day.words': { in: void; out: { text: string } }
}
export interface DayPush { day: Day }
