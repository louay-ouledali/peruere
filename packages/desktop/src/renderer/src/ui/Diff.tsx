import { Fragment, memo, type ReactNode } from 'react'
import { languageOf } from '../lib/paint.ts'
import { Painted } from './Painted.tsx'

export interface Line { sign: '+' | '-' | ' ' | '@'; text: string; was?: number; is?: number }

/** Reads a unified diff into lines with their numbers. */
export function readDiff(diff: string): Line[] {
  const out: Line[] = []
  let was = 0, is = 0, inside = false
  for (const row of diff.split('\n')) {
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(row)
    if (at) { was = Number(at[1]); is = Number(at[2]); if (inside) out.push({ sign: '@', text: '' }); inside = true; continue }
    if (!inside || row.startsWith('\\')) continue
    if (row.startsWith('+')) out.push({ sign: '+', text: row.slice(1), is: is++ })
    else if (row.startsWith('-')) out.push({ sign: '-', text: row.slice(1), was: was++ })
    else if (row.startsWith(' ')) out.push({ sign: ' ', text: row.slice(1), was: was++, is: is++ })
  }
  return out
}
/** A change that hasn't happened yet: the old lines, then the new ones, with what is the same around them left calm. */
export function planned(old: string, fresh: string): Line[] {
  // The end of the last line would show up as an empty line of its own.
  const [x, y] = [old.replace(/\r/g, ''), fresh.replace(/\r/g, '')]
  const cut = x.endsWith('\n') && y.endsWith('\n') ? 1 : 0
  const a = x.slice(0, x.length - cut).split('\n'), b = y.slice(0, y.length - cut).split('\n')
  let head = 0, tail = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  while (tail < a.length - head && tail < b.length - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++
  const same = (l: string): Line => ({ sign: ' ', text: l })
  return [...a.slice(0, head).map(same), ...a.slice(head, a.length - tail).map((text): Line => ({ sign: '-', text })), ...b.slice(head, b.length - tail).map((text): Line => ({ sign: '+', text })), ...a.slice(a.length - tail).map(same)]
}

const MOST = 400
/** `file`: its name says which language it is. */
export const Diff = memo(function Diff({ lines, file, onLine, marked, below }: { lines: Line[]; file?: string; /** With it, the number of a line can be pressed, and drawn over. */ onLine?: (line: number, how: 'one' | 'more' | 'over') => void; marked?: { from: number; to: number }[]; /** What stands under a line. */ below?: (line: number) => ReactNode }): ReactNode {
  const of = languageOf(file ?? '')
  return (
    <div className="diff" role="table" aria-label="Changed lines">
      <div>
        {lines.slice(0, MOST).map((l, i) => (l.sign === '@' ? <div key={i} className="diff-gap" /> : (
          <Fragment key={i}><div role="row" className={`${l.sign === '+' ? 'added' : l.sign === '-' ? 'removed' : ''}${l.is !== undefined && marked?.some((m) => l.is! >= m.from && l.is! <= m.to) ? ' on-it' : ''}`}>
            {onLine && l.is !== undefined ? <button type="button" aria-label={`Comment on line ${l.is}`} onPointerDown={(e) => { e.preventDefault(); onLine(l.is!, e.shiftKey ? 'more' : 'one') }} onPointerEnter={(e) => { if (e.buttons === 1) onLine(l.is!, 'over') }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onLine(l.is!, e.shiftKey ? 'more' : 'one'); dispatchEvent(new Event('pointerup')) } }}>{l.is}</button> : <span>{l.is ?? l.was ?? ''}</span>}<i>{l.sign}</i><code>{l.sign === '-' || !of ? l.text || ' ' : <Painted text={l.text || ' '} of={of} />}</code>
          </div>{l.is !== undefined && below?.(l.is)}</Fragment>
        )))}
        {lines.length > MOST && <p className="soft">{lines.length - MOST} more lines. Open the file to see them.</p>}
      </div>
    </div>
  )
})
