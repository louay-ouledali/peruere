import type { AppEvent, ScheduleRun } from '@app/shared'

/** What an answer did, out of what the chat keeps anyway. */
export function tally(events: readonly AppEvent[], messageId: string, now: Date): Pick<ScheduleRun, 'seconds' | 'tools' | 'told'> & { from?: Date; to?: Date } {
  const mine = events.filter((e) => 'messageId' in e && e.messageId === messageId)
  const begun = mine.find((e) => e.type === 'answer.started')
  if (!begun) return {}
  const from = new Date(begun.at), ended = mine.findLast((e) => e.type === 'answer.done' || e.type === 'answer.failed' || e.type === 'answer.stopped'), to = ended ? new Date(ended.at) : now
  const asked = mine.filter((e) => e.type === 'tool.asked')
  const results = new Map(events.flatMap((e) => (e.type === 'tool.done' ? [[e.callId, e.output] as const] : [])))
  const times = new Map<string, number>()
  for (const c of asked) times.set(c.tool, (times.get(c.tool) ?? 0) + 1)
  // Only what was really shown to the user.
  const told = asked.flatMap((c) => (c.tool === 'tell_user' && results.get(c.callId) === 'The user was told.' ? [String((c.input as { says?: unknown }).says ?? '')] : []))
  return { from, to, seconds: Math.max(0, Math.round((to.getTime() - from.getTime()) / 1_000)), tools: [...times].map(([name, n]) => ({ name, times: n })).sort((a, b) => b.times - a.times), ...(told.length ? { told } : {}) }
}

const MOST = 140
/** The first thing an answer says, in plain words and short enough for one line. Headings, tables and code are passed over. */
export function firstSaid(text: string): string | undefined {
  const lines = text.replace(/^ {0,3}(```|~~~)[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '').split(/\r?\n/)
  const line = lines.find((l) => /\p{L}/u.test(l) && !/^\s*(?:#|\||!\[|<|:?-{3,})/.test(l))
  if (!line) return undefined
  const plain = line.replace(/^\s*(?:>\s*)*(?:[-*+•]\s+|\d{1,3}[.)]\s+)?(?:\[[ x]\]\s+)?/i, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`~]+|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '').replace(/\s+/g, ' ').trim()
  // "Good morning." alone says nothing, so a very short beginning takes the next sentence along.
  const end = [...plain.matchAll(/[.!?…]["”’)]?(?=\s|$)/g)].map((m) => m.index + m[0].length).find((n) => n >= 25), said = end ? plain.slice(0, end) : plain
  if (said.length <= MOST) return said || undefined
  const cut = said.slice(0, MOST - 1), at = cut.lastIndexOf(' ')
  return `${(at > MOST / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:.]+$/, '')}…`
}
