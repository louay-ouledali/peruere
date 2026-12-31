import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { closeInside, partAt, placesOf, useInside } from '../lib/inside.ts'
import { useSide } from '../lib/side.ts'
import { IconButton } from './Icons.tsx'
import './inside.css'

const MOST = 2_000, BLOCK = 'p, li, pre, h1, h2, h3, h4, h5, h6, td, th, blockquote, summary, button, dt, dd, div, section, header, label'
/** What is no text of the page: fields, drawings, and this bar itself. */
const NOT = 'textarea, input, select, svg, script, style, .inside, .side-top, .chat-top, [aria-hidden="true"]:not(code)'

/** All places of the words that can be seen, in the order of the page. Words can run over several pieces of a line, such as a bold one. */
function look(root: Element, words: string): Range[] {
  const nodes: Text[] = [], begins: number[] = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), shown = new Map<Element, boolean>()
  let text = '', before: Element | null = null
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const block = n.parentElement?.closest(BLOCK)
    if (!n.data || !block) continue
    let is = shown.get(block)
    if (is === undefined) { is = !block.closest(NOT) && block.checkVisibility(); shown.set(block, is) }
    if (!is || n.parentElement!.closest(NOT)) continue
    // Nothing is found across the end of a line or a paragraph.
    if (before && block !== before) text += '\0'
    before = block; begins.push(text.length); nodes.push(n); text += n.data
  }
  const long = words.length
  return placesOf(text, words, MOST).map((at) => {
    const r = document.createRange(), a = partAt(begins, at), b = partAt(begins, at + long - 1)
    r.setStart(nodes[a]!, at - begins[a]!); r.setEnd(nodes[b]!, at + long - begins[b]!)
    return r
  })
}
const scroller = (e: Element | null): Element | null => { for (; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e; return null }
/** Brings a place into the middle of what is seen. */
function show(r: Range): void {
  const e = r.startContainer.parentElement
  e?.scrollIntoView({ block: 'center', inline: 'nearest' })
  const box = scroller(e)?.getBoundingClientRect(), is = r.getBoundingClientRect()
  if (box && (is.top < box.top + 40 || is.bottom > box.bottom - 40)) scroller(e)!.scrollTop += is.top - (box.top + box.height / 2)
}
const mark = (all: Range[], at: number): void => { CSS.highlights.set('inside', new Highlight(...all.filter((_, i) => i !== at))); CSS.highlights.set('inside-now', new Highlight(...(all[at] ? [all[at]] : []))) }

/** The bar over the chat, or over what is beside it. */
export function Inside({ of }: { of: 'chat' | 'side' }): ReactNode { const on = useInside((s) => s.of === of), page = useSide((s) => of === 'side' && s.kind === 'browser'); return !on ? null : page ? <PageBar /> : <Bar key={of} /> }

/** For a page of the browser. The browser looks for the words itself and marks them. */
function PageBar(): ReactNode {
  const { words, turn } = useInside(), tab = useSide((s) => s.pages.tabs.find((t) => t.id === s.pages.on)), id = tab?.id, [found, setFound] = useState({ at: 0, of: 0 }), { find, onFound } = window.bridge.side!
  useEffect(() => onFound((f) => { if (f.id === id) setFound(f) }), [id])
  // Another page, or the same one loaded again, knows nothing of it.
  useEffect(() => { if (!id || tab.loading) return; const t = setTimeout(() => find(id, words), 140); return () => clearTimeout(t) }, [id, tab?.url, tab?.loading, words])
  useEffect(() => () => { if (id) find(id, '') }, [id])
  return <Line words={words} turn={turn} at={found.at} of={found.of} many={Infinity} go={(by) => { if (id) find(id, words, by > 0 ? 'next' : 'before') }} leave={closeInside} />
}

function Bar(): ReactNode {
  const { words, turn } = useInside(), [found, setFound] = useState<{ all: Range[]; at: number }>({ all: [], at: -1 }), bar = useRef<HTMLDivElement>(null), now = useRef(found), back = useRef(document.activeElement as HTMLElement | null)
  now.current = found
  useEffect(() => {
    const root = bar.current!.parentElement!
    const put = (fresh: boolean): void => {
      const all = look(root, words), was = now.current.at
      let at = all.length ? Math.min(Math.max(was, 0), all.length - 1) : -1
      if (fresh && all.length) {
        // The first one from what is seen now on, so nobody is thrown to the beginning of a long chat.
        const top = root.getBoundingClientRect().top + 50
        let low = 0, high = all.length
        while (low < high) { const mid = (low + high) >> 1; if (all[mid]!.getBoundingClientRect().bottom < top) low = mid + 1; else high = mid }
        at = low === all.length ? all.length - 1 : low
        show(all[at]!)
      }
      mark(all, at); setFound({ all, at })
    }
    const first = setTimeout(() => put(true), 110)
    // The AI may be writing meanwhile, or a file changes. The hand stays where it is.
    let later: ReturnType<typeof setTimeout> | undefined
    const seen = new MutationObserver((m) => { if (later || m.every((x) => bar.current?.contains(x.target))) return; later = setTimeout(() => { later = undefined; put(false) }, 400) })
    seen.observe(root, { childList: true, characterData: true, subtree: true })
    return () => { clearTimeout(first); clearTimeout(later); seen.disconnect() }
  }, [words])
  useEffect(() => () => { CSS.highlights.delete('inside'); CSS.highlights.delete('inside-now') }, [])
  const go = (by: 1 | -1): void => { const { all, at } = now.current; if (!all.length) return; const next = (at + by + all.length) % all.length; show(all[next]!); mark(all, next); setFound({ all, at: next }) }
  const leave = (): void => {
    const r = now.current.all[now.current.at], s = getSelection()
    closeInside()
    if (back.current?.isConnected) back.current.focus({ preventScroll: true })
    // The place stays marked, so it can be copied or asked about.
    if (r && s && !back.current?.matches('textarea, input')) { s.removeAllRanges(); s.addRange(r) }
  }
  return <Line box={bar} words={words} turn={turn} at={found.at + 1} of={found.all.length} many={MOST} go={go} leave={leave} />
}
function Line({ box, words, turn, at, of: n, many, go, leave }: { box?: RefObject<HTMLDivElement | null>; words: string; turn: number; at: number; of: number; /** From here on it isn't counted. */ many: number; go: (by: 1 | -1) => void; leave: () => void }): ReactNode {
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { field.current?.focus(); field.current?.select() }, [turn])
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave() }
    else if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); go(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1) }
  }
  const typed = !!words.trim()
  return (
    <div className="inside" role="search" {...(box ? { ref: box } : {})} onKeyDown={key}>
      <input ref={field} type="text" spellCheck={false} maxLength={200} placeholder="Find here" aria-label="Find here" value={words} onChange={(e) => useInside.setState({ words: e.target.value })} />
      <span role="status">{!typed ? '' : n ? `${at.toLocaleString('en')} of ${n >= many ? 'many' : n.toLocaleString('en')}` : 'Nothing'}</span>
      <IconButton icon="up" look="small" tip="The one before, Shift Enter" tipAt="to-left" disabled={!n} onClick={() => go(-1)} />
      <IconButton icon="down" look="small" tip="The next one, Enter" tipAt="to-left" disabled={!n} onClick={() => go(1)} />
      <IconButton icon="close" look="small" tip="Close, Escape" tipAt="to-left" onClick={leave} />
    </div>
  )
}
