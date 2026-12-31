import { create } from 'zustand'
import type { NoteLine } from '@app/shared'
import { client } from './client.ts'
import { openNotes } from './side.ts'

/** The user's own notes. `on`: the one that is open, `new` for a fresh one, null for the list. `beside`: a new one is meant to stand beside the chat. */
export const useNotes = create<{ all: NoteLine[] | null; on: string | null; beside: boolean }>(() => ({ all: null, on: null, beside: false }))
client.on('notes', (all) => useNotes.setState({ all }))
export function showNote(id: string | null, beside = false): void { useNotes.setState({ on: id, beside }); openNotes() }
