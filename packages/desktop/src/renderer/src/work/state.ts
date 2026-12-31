import { useEffect } from 'react'
import { create } from 'zustand'
import { workPart, type WorkChange, type WorkList, type WorkTask } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp } from '../lib/store.ts'

/** The lists of the chats that were looked at. All parts of the window that show one read it here, so it is asked for once. */
const useLists = create<Record<string, WorkList | null>>(() => ({}))
let hears = false
function hear(): void {
  if (hears) return
  hears = true
  client.on('work', ({ sessionId, list }) => useLists.setState({ [sessionId]: list }))
}
async function ask(sessionId: string): Promise<void> {
  const before = useLists.getState()[sessionId], list = await client.ask('work.get', { sessionId })
  // Something newer may have come by itself meanwhile.
  if (useLists.getState()[sessionId] === before) useLists.setState({ [sessionId]: list })
}

export interface Work {
  tasks: WorkTask[]
  done: number
  of: number
  /** For the ring. `waits`: something is open, and nobody works on it. */
  state: 'runs' | 'waits' | 'done' | 'failed'
  /** How far the ring is closed, from 0 to 1. The one being done counts half. */
  part: number
  list: WorkList
}
/** What is being done in this chat, or null when there is no list. */
export function useWork(sessionId: string | null | undefined): Work | null {
  const list = useLists((s) => (sessionId ? s[sessionId] : null)), connected = useApp((s) => s.connected)
  useEffect(() => { hear(); if (sessionId && connected) void ask(sessionId).catch(() => {}) }, [sessionId, connected])
  if (!list?.tasks.length) return null
  const { part, all } = workPart(list), done = list.tasks.filter((t) => t.state === 'done').length, open = list.tasks.some((t) => t.state !== 'done' && t.state !== 'skipped')
  return { tasks: list.tasks, done, of: all, state: list.runs ? 'runs' : !open ? 'done' : list.tasks.some((t) => t.state === 'failed') ? 'failed' : 'waits', part, list }
}
/** A change by the user. What came of it comes back at once. A sentence appears when it can't be done. */
export async function changeWork(sessionId: string, change: WorkChange): Promise<void> {
  await attempt(async () => { const list = await client.ask('work.change', { sessionId, ...change }); useLists.setState({ [sessionId]: list }) })
}

/** "40 s", "3 min", "1 h 5 min". */
export function took(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`
  const m = Math.round(seconds / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}
