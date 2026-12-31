import type { ChatFile } from './files.ts'
import type { Session } from './events.ts'

/** Chats that belong together, with instructions and documents of their own. */
export interface Collection {
  id: string
  name: string
  /** Every chat in it follows these. */
  words: string
  /** Every chat in it can look things up here. */
  files: ChatFile[]
  at: string
}
export const COLLECTION_LIMITS = { most: 100, name: 80, words: 20_000, files: 100 } as const
export interface CollectionsApi {
  'collections.list': { in: void; out: Collection[] }
  /** Without `id` a new one. */
  'collections.save': { in: { id?: string; name: string; words: string }; out: Collection }
  /** Its documents go with it. Its chats stay and belong to none then. */
  'collections.remove': { in: { id: string }; out: void }
  /** Takes in a copy of a file the user picked. */
  'collections.add': { in: { id: string; path: string }; out: Collection }
  'collections.drop': { in: { id: string; fileId: string }; out: Collection }
  /** A new chat in it, or the one that is still empty. */
  'collections.begin': { in: { id: string }; out: Session }
  /** Puts a chat into it, or with null out of all. */
  'collections.put': { in: { sessionId: string; id: string | null }; out: Session }
}
export interface CollectionsPush { collections: Collection[] }
