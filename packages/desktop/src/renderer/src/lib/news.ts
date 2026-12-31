import { create } from 'zustand'
import { FIRST_BOT, type Bot, type Message, type Schedule, type Session } from '@app/shared'

/** What a job told the user while it ran. In its bot's chat these are its words, not the report of the run that follows. */
export const toldIn = (m: Pick<Message, 'steps'>): string => (m.steps ?? []).flatMap((s) => s.calls.flatMap((c) => { const says = c.tool === 'tell_user' && c.state === 'done' ? (c.input as { says?: unknown } | null)?.says : null; return typeof says === 'string' && says.trim() ? [says.trim()] : [] })).join('\n\n')

interface Seen { /** Nothing from before this counts as new. */ from: string; /** When each bot was last looked at. */ at: Record<string, string> }
const KEY = 'seen'
const read = (): Seen => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Seen; if (typeof v.from === 'string' && v.at) return v } catch { /* the first time */ } return { from: new Date().toISOString(), at: {} } }
export const useSeen = create<Seen>(read)
useSeen.subscribe((s) => localStorage.setItem(KEY, JSON.stringify(s)))
export const sawIt = (id: string): void => useSeen.setState((s) => ({ at: { ...s.at, [id]: new Date().toISOString() } }))

export interface Mate { bot: Bot; /** What it does by itself. */ jobs: Schedule[]; /** The newest first. */ chats: Session[]; note?: 'Needs you' | 'Wrote to you' | 'At work'; /** The chat with the news. */ news?: string }
const RANK = { 'Needs you': 0, 'Wrote to you': 1, 'At work': 2 }
/** Whose chat it is: the bot it was begun with, or the one whose job began it. The app's own voice has none: those are simply the chats. */
export function mateOf(s: Pick<Session, 'botId' | 'schedule'>, bots: Bot[], schedules: Schedule[]): string | null {
  const id = s.botId ?? (s.schedule && schedules.find((x) => x.id === s.schedule!.id)?.botId)
  return id && id !== FIRST_BOT && bots.some((b) => b.id === id && b.on) ? id : null
}
/** The bots that are on, with their chats. One that needs the user, wrote or works stands first, then the one with the newest chat. */
export function crewOf(bots: Bot[], schedules: Schedule[], sessions: Session[], seen: Seen): Mate[] {
  const of = Map.groupBy(sessions.filter((s) => !s.archived), (s) => mateOf(s, bots, schedules))
  return bots.filter((b) => b.on && b.id !== FIRST_BOT).map((bot): Mate => {
    const chats = [...of.get(bot.id) ?? []].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)), jobs = schedules.filter((s) => s.botId === bot.id), is = { bot, jobs, chats }
    const asks = chats.find((s) => s.state === 'needs-you'), works = chats.find((s) => s.state !== 'idle')
    if (asks || jobs.some((j) => j.on && j.problem)) return { ...is, note: 'Needs you', ...(asks ? { news: asks.id } : {}) }
    // A job that keeps quiet had something to say only when it told the user so.
    const wrote = jobs.flatMap((j) => j.runs.filter((r) => r.state === 'done' && r.sessionId && r.at > (seen.at[bot.id] ?? seen.from) && (!j.quietly || r.told?.length))).sort((a, b) => (a.at < b.at ? 1 : -1))[0]
    if (wrote) return { ...is, note: 'Wrote to you', news: wrote.sessionId! }
    return works ? { ...is, note: 'At work', news: works.id } : is
  }).map((m, i) => ({ m, i })).sort((a, b) => (a.m.note ? RANK[a.m.note] : 3) - (b.m.note ? RANK[b.m.note] : 3) || (b.m.chats[0]?.updatedAt ?? '').localeCompare(a.m.chats[0]?.updatedAt ?? '') || a.i - b.i).map((x) => x.m)
}
