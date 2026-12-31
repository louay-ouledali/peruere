import { useEffect } from 'react'
import { create } from 'zustand'
import { client } from './client.ts'
import { isFileName } from './paint.ts'
import { hasSide } from './side.ts'
import { useApp } from './store.ts'

/** What a name in an answer means in the project of its chat. null: nothing there. Missing: not asked yet. */
const useKnown = create<Record<string, string | null>>(() => ({}))
const waiting = new Map<string, Set<string>>(), keyOf = (sessionId: string, name: string): string => `${sessionId}\n${name}`
const chats = new Map<string, object>()
function forget(chat: string): void {
  chats.delete(chat)
  waiting.delete(chat)
  useKnown.setState((s) => Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith(`${chat}\n`))), true)
}
let heard = false
/** Asks once for all names that stand on the screen, not once for each. */
function ask(sessionId: string, name: string): void {
  // What isn't there may be made a moment later.
  if (!heard) {
    heard = true
    client.on('event', (e) => { if (e.type === 'session.deleted') forget(e.sessionId) })
    client.on('project.changed', (p) => useKnown.setState((s) => Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== null || !k.startsWith(`${p.sessionId}\n`))), true))
  }
  const chat = chats.get(sessionId) ?? {}
  chats.set(sessionId, chat)
  const names = waiting.get(sessionId) ?? new Set<string>()
  names.add(name)
  if (names.size > 1) return
  waiting.set(sessionId, names)
  setTimeout(() => {
    if (waiting.get(sessionId) !== names) return
    waiting.delete(sessionId)
    // The service takes a hundred at a time.
    for (let from = 0; from < names.size; from += 100) {
      const all = [...names].slice(from, from + 100)
      void client.ask('project.where', { sessionId, names: all }).then((is) => {
        if (chats.get(sessionId) === chat) useKnown.setState(Object.fromEntries(all.map((n, i) => [keyOf(sessionId, n), is[i] ?? null])))
      }, () => {})
    }
  }, 30)
}
export interface Spoken { name: string; from?: number; to?: number }
/** Reads "src/prices.js:12-20" or "prices.js". null when it doesn't look like a file. */
export function spokenFile(text: string): Spoken | null {
  const m = /^(?:\.\/)?([^\s:*?"<>|`]+?)(?::(\d{1,6})(?:-(\d{1,6})|:\d+)?|#L(\d{1,6})(?:-L?(\d{1,6}))?)?$/.exec(text.trim())
  if (!m || m[1]!.length > 300 || !isFileName(m[1]!)) return null
  const from = Number(m[2] ?? m[4] ?? 0), to = Number(m[3] ?? m[5] ?? 0)
  return { name: m[1]!, ...(from ? { from, ...(to > from ? { to } : {}) } : {}) }
}
/** The file these words mean, when the open chat works in a folder that has it. */
export function useWhere(text: string): (Spoken & { sessionId: string; path: string }) | null {
  const spoken = text.length < 340 ? spokenFile(text) : null, sessionId = useApp((s) => (spoken && hasSide() && s.open && s.sessions.find((x) => x.id === s.open)?.folder ? s.open : null))
  const path = useKnown((s) => (sessionId && spoken ? s[keyOf(sessionId, spoken.name)] : null)), name = spoken?.name
  useEffect(() => { if (sessionId && name && path === undefined) ask(sessionId, name) }, [sessionId, name, path])
  return spoken && sessionId && path ? { ...spoken, sessionId, path } : null
}
