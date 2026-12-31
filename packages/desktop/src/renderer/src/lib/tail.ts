import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useInside } from './inside.ts'

export const FIRST = 60
const MOST = 480, NEAR = 1_200

/** How many messages are left out at the beginning after one more step: as many again as stand there now, up to a limit. */
export const earlier = (from: number, count: number): number => Math.max(0, from - Math.min(MOST, Math.max(FIRST, count - from)))

/**
 * A long chat builds only its newest messages. Coming near their beginning brings the ones before, and looking for words in the chat brings all.
 * What is read stays where it is.
 */
export function useTail(id: string, count: number, box: RefObject<HTMLElement | null>): { from: number; near: () => void } {
  const all = useInside((s) => s.of === 'chat'), [at, setAt] = useState({ id: '', from: 0 }), held = useRef<{ part: Element; top: number } | null>(null)
  // Another chat, or one that has only now been read. A chat that got shorter still shows its newest messages.
  const newest = Math.max(0, count - FIRST), from = all ? 0 : at.id === id ? Math.min(at.from, newest) : newest
  if (count && (at.id !== id || at.from !== from)) setAt({ id, from })
  /** Remembers the first message that is seen, and where. The browser does this only sometimes. */
  const hold = (): void => {
    const b = box.current, top = b?.getBoundingClientRect().top ?? 0, part = [...b?.querySelector('.column')?.children ?? []].find((x) => x.getBoundingClientRect().bottom > top)
    held.current = part ? { part, top: part.getBoundingClientRect().top } : null
  }
  const near = (): void => {
    const b = box.current
    if (!b || !from || held.current || b.scrollTop > NEAR) return
    hold(); setAt({ id, from: earlier(from, count) })
  }
  useEffect(() => useInside.subscribe((now, was) => { if (now.of === 'chat' && was.of !== 'chat') hold() }), [])
  useLayoutEffect(() => {
    const h = held.current
    held.current = null
    const b = box.current, column = b?.querySelector('.column')
    if (!b || !column || !h?.part.isConnected) return
    b.scrollTop += h.part.getBoundingClientRect().top - h.top
    // What came above has its real height only once it is drawn, so for a moment every change of it is made up for, before anybody sees it.
    const place = (): number => h.part.getBoundingClientRect().top + b.scrollTop
    let was = place()
    b.style.overflowAnchor = 'none'
    const sizes = new ResizeObserver(() => { const now = place(); if (Math.abs(now - was) >= 1) b.scrollTop += now - was; was = now })
    sizes.observe(column)
    const end = (): void => { sizes.disconnect(); b.style.overflowAnchor = '' }, t = setTimeout(end, 500)
    return () => { clearTimeout(t); end() }
  }, [from])
  // On a high screen, a few short messages may leave nothing to scroll.
  useLayoutEffect(() => { const b = box.current; if (b && from && b.scrollHeight <= b.clientHeight + 1) near() })
  return { from, near }
}
