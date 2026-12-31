import { marked, type Session } from '@app/shared'

export type Day = 'Today' | 'Yesterday' | 'Earlier'
/** Under which heading a chat stands in the list. */
export function dayOf(iso: string, now = new Date()): Day {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()), before = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1), at = new Date(iso)
  return at >= today ? 'Today' : at >= before ? 'Yesterday' : 'Earlier'
}
/** Puts what comes in order under its heading, and leaves out headings without anything. */
export function byDay<T extends { updatedAt: string }>(all: T[], now = new Date()): { day: Day; all: T[] }[] {
  const out: { day: Day; all: T[] }[] = []
  for (const x of all) { const day = dayOf(x.updatedAt, now), same = out.find((g) => g.day === day); if (same) same.all.push(x); else out.push({ day, all: [x] }) }
  return out
}
/** Of the chats that one schedule began, the list shows the newest, the open one and those that need somebody. The page of the schedule has them all. */
export function inList(sessions: Session[], open: string | null): Session[] {
  const seen = new Set<string>()
  return sessions.filter((s) => { if (!s.schedule) return true; const newest = !seen.has(s.schedule.id); seen.add(s.schedule.id); return newest || s.id === open || s.state !== 'idle' })
}
/** The list as it stands on the screen: those with a pin first, whatever their day is, and without those that were put away. `most`: so many of the others. */
export function groupsOf(sessions: Session[], open: string | null, most = Infinity, label?: string): { day: Day | 'Pinned'; all: Session[] }[] {
  const all = marked(sessions, label ? { label } : {}), pinned = all.filter((s) => s.pinned)
  return [...(pinned.length ? [{ day: 'Pinned' as const, all: pinned }] : []), ...byDay(inList(all.filter((s) => !s.pinned), open).slice(0, most))]
}
