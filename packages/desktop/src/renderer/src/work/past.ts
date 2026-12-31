import { create } from 'zustand'

/** Which commit is open in the history of each chat, so that a line of a file can lead to the one it comes from. */
export const usePast = create<{ open: Record<string, string> }>(() => ({ open: {} }))
export function openCommit(sessionId: string, id: string | null): void {
  usePast.setState((s) => { const { [sessionId]: _, ...rest } = s.open; return { open: id ? { ...rest, [sessionId]: id } : rest } })
}
