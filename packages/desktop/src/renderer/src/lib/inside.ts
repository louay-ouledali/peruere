import { create } from 'zustand'
import { useSide } from './side.ts'

/** Finding words in what is open: the chat, or what stands beside it. Ctrl F opens it. */
export const useInside = create<{ of: 'chat' | 'side' | null; words: string; /** Counts up each time it is asked for, so the field gets the hand again. */ turn: number }>(() => ({ of: null, words: '', turn: 0 }))
/** `page`: it was asked for in a page of the browser, which draws over the window and has the hand itself. */
export function openInside(page = false): void {
  const marked = getSelection(), at = marked?.anchorNode, on = (n: Node | null | undefined): boolean => !!(n instanceof Element ? n : n?.parentElement)?.closest('.side'), { open: side, kind } = useSide.getState(), can = side && kind !== 'terminal'
  const words = marked?.toString().trim() ?? '', hidden = !!document.querySelector<HTMLElement>('.beside-chat')?.hidden
  // A terminal has its own way to look back.
  if (hidden && !can) return
  useInside.setState((s) => ({ of: can && (page || hidden || on(document.activeElement) || (words && on(at))) ? 'side' : 'chat', words: words && words.length <= 100 && !words.includes('\n') ? words : s.words, turn: s.turn + 1 }))
}
export const closeInside = (): void => useInside.setState({ of: null })

/** Small letters, and every kind of space as a blank. It keeps the length, so a place in it is the same place in the text. */
export function plain(text: string): string {
  const l = text.toLowerCase()
  return (l.length === text.length ? l : Array.from(text, (c) => { const x = c.toLowerCase(); return x.length === c.length ? x : c }).join('')).replace(/\s/g, ' ')
}
/** Where the words begin, one after the other. */
export function placesOf(text: string, words: string, most = 2_000): number[] {
  const out: number[] = [], all = plain(text), one = plain(words)
  if (one.trim()) for (let i = all.indexOf(one); i >= 0 && out.length < most; i = all.indexOf(one, i + one.length)) out.push(i)
  return out
}
/** In which part a place lies, when the parts begin at these numbers. */
export function partAt(begins: readonly number[], place: number): number {
  let low = 0, high = begins.length - 1
  while (low < high) { const mid = (low + high + 1) >> 1; if (begins[mid]! <= place) low = mid; else high = mid - 1 }
  return low
}
