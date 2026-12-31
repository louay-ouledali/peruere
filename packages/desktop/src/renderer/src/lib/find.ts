import { create } from 'zustand'
import { hits, once, plain } from './seek.ts'

/** One place somebody can go to, or one thing that can be done, from the search for everything. */
export interface Goal { id: string; name: string; /** What it is, in a few words. */ note: string; /** Other words for the same thing. */ also?: string; run: () => unknown }

/** What is typed there. null: it is closed. */
export const useFind = create<{ words: string | null }>(() => ({ words: null }))
export const openFind = (words = ''): void => useFind.setState({ words })
export const closeFind = (): void => useFind.setState({ words: null })

const wordsOf = (s: string): string[] => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const named = once((s) => ({ name: plain(s), words: ` ${wordsOf(s).join(' ')}` }))
/** 0: not meant. A name that begins with what was typed counts most, another word for it least. */
export function fit(words: string, g: Pick<Goal, 'name' | 'also'>): number {
  const want = plain(words.trim()), { name, words: inName } = named(g.name)
  if (!want) return 0
  return name.startsWith(want) ? 4 : inName.includes(` ${wordsOf(want).join(' ')}`) ? 3 : hits(words, g.name) ? 2 : g.also && hits(words, g.name, g.also) ? 1 : 0
}
/** The best of all kinds, the best first. No kind takes more than its share, so many chats with a word don't hide the setting. */
export function best(words: string, kinds: Goal[][], most = 9, share = 4): Goal[] {
  return kinds.flatMap((all) => all.map((g) => ({ g, n: fit(words, g) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, share)).sort((a, b) => b.n - a.n).slice(0, most).map((x) => x.g)
}
