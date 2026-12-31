import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { block } from '../lib/ask.ts'
import { putToChat } from '../lib/put.ts'
import { put } from '../lib/shelf.ts'
import { atDesk, hasSide, openSide, openUses } from '../lib/side.ts'

const LONGEST = 6_000
/** The answer, the output of a command, or the file beside the chat, that both ends of the marked words belong to. */
const inAnswer = (n: Node): Element | null => (n instanceof Element ? n : n.parentElement)?.closest('.messages .answer, .runs-screen, .reader-text') ?? null
/** What can be a name in the code. */
const NAME = /^[\p{L}_$][\p{L}\p{N}_$]{1,99}$/u

/** Words that were marked in an answer or a terminal: one click takes them into the message, so nobody has to describe which part is meant. */
export function Marked({ draft }: { draft: string }): ReactNode {
  const [at, setAt] = useState<{ x: number; y: number; text: string; printed: boolean; /** In a file of the project. */ file?: { path: string; line: number } } | null>(null)
  useEffect(() => {
    const look = (): void => {
      const s = getSelection(), r = s && !s.isCollapsed && s.rangeCount ? s.getRangeAt(0) : null, text = s?.toString().trim() ?? '', a = r && inAnswer(r.startContainer)
      if (!r || !a || a !== inAnswer(r.endContainer) || text.length < 2) { setAt(null); return }
      const b = r.getBoundingClientRect(), above = b.top > 110
      setAt({ x: Math.min(innerWidth - 90, Math.max(90, b.left + b.width / 2)), y: above ? b.top - 42 : Math.min(innerHeight - 60, b.bottom + 8), text: text.length > LONGEST ? `${text.slice(0, LONGEST)} …` : text, printed: !a.matches('.answer'), ...(a.matches('.reader-text') ? { file: { path: a.getAttribute('data-file')!, line: Number((r.startContainer instanceof Element ? r.startContainer : r.startContainer.parentElement)?.closest('.reader-piece > div')?.querySelector('[data-n]')?.getAttribute('data-n')) || 1 } } : {}) })
    }
    // The browser changes what is marked only after the click itself.
    const soon = (): void => { setTimeout(look, 0) }, key = (e: KeyboardEvent): void => { if (e.shiftKey || e.key === 'Shift') soon() }, away = (): void => setAt(null), gone = (): void => { if (getSelection()?.isCollapsed) setAt(null) }
    addEventListener('mouseup', soon); addEventListener('keyup', key); addEventListener('scroll', away, true); addEventListener('resize', away); document.addEventListener('selectionchange', gone)
    return () => { removeEventListener('mouseup', soon); removeEventListener('keyup', key); removeEventListener('scroll', away, true); removeEventListener('resize', away); document.removeEventListener('selectionchange', gone) }
  }, [])
  useEffect(() => setAt(null), [draft])
  if (!at) return null
  const take = (): void => { putToChat(draft, at.file ? `In \`${at.file.path}:${at.file.line}\`:\n\n${block(at.text)}` : at.printed ? block(at.text) : `“${at.text}”`); getSelection()?.removeAllRanges(); setAt(null) }
  return createPortal(<div className="marked" style={{ left: at.x, top: at.y }} onMouseDown={(e) => e.preventDefault()} onMouseUp={(e) => e.stopPropagation()}>
    <button type="button" onClick={take}>Ask about this</button>{hasSide() && atDesk() && <button type="button" onClick={() => { if (put(draft, { kind: 'text', text: at.printed ? block(at.text) : at.text })) openSide(null); getSelection()?.removeAllRanges(); setAt(null) }}>Keep beside</button>}{at.file && atDesk() && NAME.test(at.text) && <button type="button" onClick={() => { openUses({ sessionId: draft, name: at.text, ...at.file }); setAt(null) }}>Where it is used</button>}
  </div>, document.body)
}
