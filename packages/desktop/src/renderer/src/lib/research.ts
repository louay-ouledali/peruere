import { create } from 'zustand'
import type { Effort, Message, ResearchGuess, ResearchSize } from '@app/shared'
import { client } from './client.ts'

/** Chats whose next message is a task for a research, and how large it will be. The start page keeps its own in `start`. */
export const useMode = create<Record<string, ResearchSize | undefined>>(() => ({}))
export const setMode = (sessionId: string, size: ResearchSize | undefined): void => useMode.setState({ [sessionId]: size })

export const guessFor = (sessionId: string | undefined, modelId: string | null, effort: Effort): Promise<ResearchGuess[]> => client.ask('research.estimate', { ...(sessionId ? { sessionId } : {}), ...(modelId ? { modelId } : {}), effort })
export const running = (m: Message | undefined): boolean => m?.research?.state === 'working' || m?.research?.state === 'needs-you'
