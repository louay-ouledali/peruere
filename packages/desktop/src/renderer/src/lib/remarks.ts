import { create } from 'zustand'

/** A sentence on some lines of a changed file. It waits, per chat, until all are sent as one message. */
export interface Remark { id: string; path: string; from: number; to: number; code: string[]; text: string }
type Lines = readonly { sign: '+' | '-' | ' ' | '@'; text: string; is?: number }[]

const KEY = 'remarks'
const stored = (): Record<string, Remark[]> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Remark[]> } catch { return {} } }
export const useRemarks = create<{ of: Record<string, Remark[]> }>(() => ({ of: stored() }))
function put(chat: string, all: Remark[]): void {
  const of = { ...useRemarks.getState().of, [chat]: all }
  if (!all.length) delete of[chat]
  useRemarks.setState({ of })
  try { localStorage.setItem(KEY, JSON.stringify(of)) } catch { /* Then they wait only as long as the window is open. */ }
}
const of = (chat: string): Remark[] => useRemarks.getState().of[chat] ?? []

/** The lines from one number to another, as the file is now. Lines that were taken out have no number and can't be marked. */
const linesFrom = (lines: Lines, from: number, to: number): string[] => lines.filter((l) => l.is !== undefined && l.is >= from && l.is <= to).map((l) => l.text)

export function addRemark(chat: string, path: string, lines: Lines, a: number, b: number, text: string): void {
  const from = Math.min(a, b), to = Math.max(a, b), code = linesFrom(lines, from, to), said = text.trim()
  if (!said || !code.length) return
  put(chat, [...of(chat), { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, path, from, to, code, text: said }])
}
export const dropRemark = (chat: string, id: string): void => put(chat, of(chat).filter((r) => r.id !== id))
export const dropRemarks = (chat: string, ids: readonly string[]): void => put(chat, of(chat).filter((r) => !ids.includes(r.id)))

const at = (all: readonly string[], part: readonly string[]): number => all.findIndex((_, i) => part.every((x, k) => all[i + k] === x))
/** What a remark becomes when a later look at its file shows other lines: it moves with its lines, and goes when they were taken out. */
export function moved(r: Remark, lines: Lines): Remark | null {
  const now = lines.filter((l) => l.is !== undefined), found = at(now.map((l) => l.text), r.code)
  if (found >= 0) { const from = now[found]!.is!; return from === r.from ? r : { ...r, from, to: from + r.code.length - 1 } }
  // Not among what is shown: only a line that is shown as taken out says that they are gone.
  return at(lines.filter((l) => l.sign === '-' || l.sign === ' ').map((l) => l.text), r.code) >= 0 ? null : r
}
export function lookedAt(chat: string, path: string, lines: Lines): void {
  const all = of(chat), next = all.flatMap((r) => (r.path === path ? (moved(r, lines) ?? []) : r))
  if (next.length !== all.length || next.some((r, i) => r !== all[i])) put(chat, next)
}

/** All of them as one message, each with its lines. */
export function asMessage(all: readonly Remark[]): string {
  return all.map((r) => {
    // A fence longer than any in the lines, so they can't end it.
    const fence = '`'.repeat(Math.max(3, ...r.code.flatMap((l) => (l.match(/`+/g) ?? []).map((x) => x.length + 1))))
    return `${r.path}, ${r.from === r.to ? `line ${r.from}` : `lines ${r.from} to ${r.to}`}: ${r.text}\n${fence}\n${r.code.join('\n')}\n${fence}`
  }).join('\n\n')
}
