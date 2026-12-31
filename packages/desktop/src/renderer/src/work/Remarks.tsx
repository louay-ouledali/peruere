import { useEffect, useState, type ReactNode } from 'react'
import { client } from '../lib/client.ts'
import { addRemark, asMessage, dropRemark, dropRemarks, lookedAt, useRemarks, type Remark } from '../lib/remarks.ts'
import { attempt } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { Diff, type Line } from '../ui/Diff.tsx'
import { IconButton } from '../ui/Icons.tsx'
import './remarks.css'

const NONE: Remark[] = []
const where = (from: number, to: number): string => (from === to ? `line ${from}` : `lines ${from} to ${to}`)

/** A changed file whose lines can be written on: press a number, or draw over several. */
export function Remarked({ chat, path, lines }: { chat: string; path: string; lines: Line[] }): ReactNode {
  const [picked, setPicked] = useState<[number, number] | null>(null), [first, setFirst] = useState<number | null>(null), [text, setText] = useState('')
  const all = useRemarks((s) => s.of[chat]) ?? NONE, mine = all.filter((r) => r.path === path)
  useEffect(() => lookedAt(chat, path, lines), [chat, path, lines])
  useEffect(() => { if (first === null) return; const end = (): void => setFirst(null); addEventListener('pointerup', end); return () => removeEventListener('pointerup', end) }, [first])
  const pick = (line: number, how: 'one' | 'more' | 'over'): void => {
    if (how === 'over') { if (first !== null) setPicked([Math.min(first, line), Math.max(first, line)]); return }
    if (how === 'more' && picked) return setPicked([Math.min(picked[0], line), Math.max(picked[1], line)])
    setPicked([line, line]); setFirst(line)
  }
  const away = (): void => { setPicked(null); setFirst(null); setText('') }
  const keep = (): void => { if (!picked || !text.trim()) return; addRemark(chat, path, lines, picked[0], picked[1], text); away() }
  const below = (line: number): ReactNode => (
    <>
      {mine.filter((r) => r.to === line).map((r) => <div key={r.id} className="remark"><p>{r.text}</p><IconButton icon="close" tip="Take this comment away" onClick={() => dropRemark(chat, r.id)} /></div>)}
      {picked?.[1] === line && first === null && (
        <form className="remark write" onSubmit={(e) => { e.preventDefault(); keep() }}>
          <textarea autoFocus rows={1} value={text} maxLength={2_000} aria-label={`A comment on ${where(picked[0], picked[1])}`} placeholder={`What should change in ${where(picked[0], picked[1])}?`} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); away() } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); keep() } }} />
          <Button small type="submit" disabled={!text.trim()}>Add</Button><Button small look="quiet" type="button" onClick={away}>Leave it</Button>
        </form>
      )}
    </>
  )
  return (
    <>
      {!all.length && !picked && <p className="remark-how">Press the number of a line to write a comment on it.</p>}
      <Diff lines={lines} file={path} onLine={pick} marked={[...mine, ...(picked ? [{ from: picked[0], to: picked[1] }] : [])]} below={below} />
    </>
  )
}

/** What waits to be sent, under the newest changes of the chat, so it stands in one place only. `open`: the file whose comments can be seen in its lines. */
export function Waiting({ chat, open }: { chat: string; open: string | null }): ReactNode {
  const all = useRemarks((s) => s.of[chat]) ?? NONE, [busy, setBusy] = useState(false)
  if (!all.length) return null
  const others = all.filter((r) => r.path !== open)
  const send = async (): Promise<void> => {
    setBusy(true)
    const sent = all.map((r) => r.id)
    await attempt(async () => { await client.ask('chat.send', { sessionId: chat, text: asMessage(all) }); dropRemarks(chat, sent) })
    setBusy(false)
  }
  return (
    <div className="remarks">
      {others.length > 0 && <ul>{others.map((r) => <li key={r.id}><span><b>{r.text}</b><span>{r.path}, {where(r.from, r.to)}</span></span><IconButton icon="close" tip="Take this comment away" onClick={() => dropRemark(chat, r.id)} /></li>)}</ul>}
      <Button small look="main" disabled={busy} onClick={() => void send()}>{all.length === 1 ? 'Send the comment' : `Send ${all.length} comments`}</Button>
    </div>
  )
}
