/** Everything worth telling the user, kept in one place. */
export type NewsKind = 'asks' | 'bot' | 'reminder' | 'done' | 'failed' | 'follow' | 'download' | 'team' | 'phone' | 'quiet'
export interface NewsGo { to: 'chat' | 'bot' | 'followed' | 'models' | 'team' | 'phone' | 'research'; /** A chat, a bot or a followed thing. */ id?: string }
export interface NewsItem {
  id: string
  at: string
  kind: NewsKind
  title: string
  says: string
  scheduleId?: string
  botId?: string
  go: NewsGo
  seen: boolean
  /** It came during quiet time, so nobody was told. */
  held?: true
  /** It needs nothing any more, or was removed. */
  gone?: true
  /** Why it came, in one line. */
  why?: string
}
export interface QuietTime {
  /** null: there is no quiet time now. */
  until: string | null
  /** What still comes through. Reminders the user set themselves always do. */
  lets: 'nothing' | 'asks'
}
export const NEWS_LIMITS = { kept: 300, days: 30, says: 300 } as const
export interface NewsApi {
  /** Newest first. */
  'news.list': { in: { before?: string; most?: number }; out: NewsItem[] }
  'news.seen': { in: { ids: string[] | 'all' }; out: void }
  'news.remove': { in: { ids: string[] }; out: void }
  /** Which chat is on the screen now, or none. What is about it counts as seen. */
  'news.open': { in: { sessionId: string | null; on?: 'window' | 'phone' }; out: void }
  'quiet.get': { in: void; out: QuietTime }
  /** A time, the end of the running or next appointment of today, or null to end it. */
  'quiet.set': { in: { until: string | null; lets?: 'nothing' | 'asks' }; out: QuietTime }
}
export interface NewsPush {
  /** The new or changed ones. */
  news: NewsItem[]
  quiet: QuietTime
}
