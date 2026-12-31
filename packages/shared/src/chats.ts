import type { Session } from './events.ts'
import type { ChatFile } from './files.ts'

/** Pinning, putting away and naming chats, and chats that come in from elsewhere or go out into a file. */
export const LABEL_LIMITS = { letters: 30, each: 5 } as const
export type ChatsFrom = 'chatgpt' | 'claude' | 'own'
export const FROM_WORDS: Record<ChatsFrom, string> = { chatgpt: 'ChatGPT', claude: 'Claude', own: 'this app' }
/** One chat of a file, before anything is taken in. `there`: it was brought in before. */
export interface FoundChat { id: string; title: string; at: string; messages: number; there?: true }
export interface FoundChats { token: string; from: ChatsFrom; chats: FoundChat[]; /** So many had no words in them or could not be read. */ left: number }
export type PaperKind = 'docx' | 'pdf'
export interface ChatsApi {
  /** Missing: stays as it is. An archived chat comes back as soon as something is written in it. */
  'sessions.mark': { in: { id: string; pinned?: boolean; archived?: boolean; labels?: string[] }; out: Session }
  /** Reads a file the user picked: the export of ChatGPT or Claude as it is, or one of this app. Nothing is kept yet. */
  'chats.read': { in: { path: string }; out: FoundChats }
  /** Without `ids` all that are not there yet. */
  'chats.take': { in: { token: string; ids?: string[] }; out: { taken: number } }
  /** `text` is for reading, `file` can be brought in again. Without `ids` all chats. */
  'chats.write': { in: { path: string; as: 'text' | 'file'; ids?: string[] }; out: { chats: number } }
  /** One answer, or without `messageId` the whole chat, as Word or PDF. The file waits to be saved, and is cleared away after two days. What could not be put into it stands at its end in words. */
  /** One piece of an answer in another language, by its number from 0. `to` is a key of VOICE_LANGUAGES. Nothing of it goes into the chat. */
  'chats.translate': { in: { sessionId: string; messageId: string; to: string; part: number }; out: { text: string; parts: number } }
  'chats.paper': { in: { sessionId: string; messageId?: string; as: PaperKind }; out: ChatFile }
}
/** Pinned ones first, then the rest in their order. Archived ones only when they are asked for. */
export const marked = <T extends Pick<Session, 'pinned' | 'archived' | 'labels'>>(all: T[], o: { archived?: boolean; label?: string } = {}): T[] => {
  const fit = all.filter((s) => !!s.archived === !!o.archived && (!o.label || s.labels?.includes(o.label)))
  return [...fit.filter((s) => s.pinned), ...fit.filter((s) => !s.pinned)]
}
/** All labels in use, those of the most chats first. */
export const labelsOf = (all: Pick<Session, 'labels'>[]): string[] => { const n = new Map<string, number>(); for (const s of all) for (const l of s.labels ?? []) n.set(l, (n.get(l) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([l]) => l) }
