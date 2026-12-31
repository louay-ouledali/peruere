/** Searching everything the user has at once. No model of its own. */
export type MineKind = 'chat' | 'note' | 'file' | 'memory' | 'followed'
import type { Message } from './events.ts'

export interface Hit {
  n: number
  kind: MineKind | 'service'
  title: string
  /** A few lines around the words. */
  piece: string
  at: string
  go: { to: 'chat' | 'note' | 'followed' | 'memory' | 'page'; id?: string }
  /** Of a file, to open it. */
  fileId?: string
  /** Of a followed thing, whose it is. */
  botId?: string
  /** Of a chat, where the words stand, if that is known. */
  messageId?: string
}
/** What the text of an answer names with [2], out of this answer and the calls of the answers before it. */
export function hitsOf(m: Pick<Message, 'text' | 'steps'>, before: readonly Pick<Message, 'steps'>[] = []): Hit[] {
  const all = new Map<number, Hit>()
  for (const x of [...before, m]) for (const s of x.steps ?? []) for (const c of s.calls) for (const h of c.hits ?? []) all.set(h.n, h)
  const named = [...m.text.matchAll(/\[(\d{1,4}(?:\s*,\s*\d{1,4})*)\](?!\()/g)].flatMap((x) => x[1]!.split(',').map(Number))
  return [...new Set(named)].flatMap((n) => all.get(n) ?? [])
}
export interface MineApi {
  /** Best first: how many of the words, how rare each one is, how new. */
  'mine.find': { in: { words: string; kinds?: MineKind[]; most?: number }; out: Hit[] }
  'mine.kinds': { in: void; out: { chats: number; notes: number; files: number; memory: number; followed: number; services: string[] } }
}
