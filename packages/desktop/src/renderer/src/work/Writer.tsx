import { memo, useLayoutEffect, useMemo, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { languageOf, paintLines, type Part } from '../lib/paint.ts'
import { moved, nextLine, remarked, signsOf, stepOf, type Put } from '../lib/write.ts'
import './writer.css'

const PIECE = 100
const same = (a: Part[][], b: Part[][]): boolean => a.length === b.length && a.every((l, i) => { const m = b[i]!; return l.length === m.length && l.every((p, k) => p[0] === m[k]![0] && p[1] === m[k]![1]) })
/** A hundred lines. Only the ones that were written in are drawn again. */
const Lines = memo(function Lines({ from, lines }: { from: number; lines: Part[][] }): ReactNode {
  return <div className="reader-piece">{lines.map((parts, i) => <div key={i}><span data-n={from + i} /><code>{parts.length ? parts.map(([kind, t], k) => (kind ? <span key={k} className={`is-${kind}`}>{t}</span> : t)) : '\n'}</code></div>)}</div>
}, (a, b) => a.from === b.from && same(a.lines, b.lines))

/** Writing in a file by hand. The painted lines lie below, and the field above them shows only the hand and what is marked. */
export function Writer({ text, path, at, onChange, onSave, onLeave }: { text: string; path: string; /** The line to begin in. */ at?: number; onChange: (text: string) => void; onSave: () => void; onLeave: () => void }): ReactNode {
  const field = useRef<HTMLTextAreaElement>(null), lines = useMemo(() => paintLines(text, languageOf(path)), [text, path]), first = useRef({ text, at })
  useLayoutEffect(() => {
    const f = field.current!, { text: t, at: n } = first.current, to = n ? t.split('\n').slice(0, n - 1).join('\n').length + (n > 1 ? 1 : 0) : 0
    f.focus({ preventScroll: true }); f.setSelectionRange(to, to)
    if (n) f.closest('.reader-text')?.querySelector(`[data-n="${n}"]`)?.scrollIntoView({ block: 'center' })
  }, [])
  // The way of the browser keeps its own way back, so Ctrl Z takes back each of these too.
  const put = (p: Put): void => {
    const f = field.current!
    f.setSelectionRange(...p.at)
    if (p.words) document.execCommand('insertText', false, p.words); else if (p.at[0] !== p.at[1]) document.execCommand('delete')
    f.setSelectionRange(p.from, p.to)
  }
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.nativeEvent.isComposing) return
    const f = e.currentTarget, h = { text: f.value, from: f.selectionStart, to: f.selectionEnd }, ctrl = e.ctrlKey && !e.altKey, done = (go: () => void): void => { e.preventDefault(); e.stopPropagation(); go() }
    if (e.key === 'Tab' && !ctrl && !e.altKey) done(() => put(moved(h, stepOf(f.value), e.shiftKey)))
    else if (e.key === 'Enter' && !ctrl && !e.altKey && !e.shiftKey) done(() => put(nextLine(h, stepOf(f.value))))
    else if (ctrl && e.key.toLowerCase() === 's') done(onSave)
    else if (ctrl && (e.key === '/' || e.key === '#')) { const signs = signsOf(path); if (signs) done(() => put(remarked(h, signs))) }
    else if (e.key === 'Escape') done(onLeave)
  }
  return (
    <div className="reader-text writing"><div style={{ '--digits': `${String(lines.length).length}ch` } as object}>
      {Array.from({ length: Math.ceil(lines.length / PIECE) }, (_, p) => <Lines key={p} from={p * PIECE + 1} lines={lines.slice(p * PIECE, (p + 1) * PIECE)} />)}
      <textarea ref={field} aria-label={`Text of ${path}`} spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off" value={text} onChange={(e) => onChange(e.target.value)} onKeyDown={keys} />
    </div></div>
  )
}
