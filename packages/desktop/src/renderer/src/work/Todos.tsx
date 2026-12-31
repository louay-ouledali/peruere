import { useEffect, useState, type ReactNode } from 'react'
import { aboutNote, type OpenNotes } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { putToChat } from '../lib/put.ts'
import { atDesk, openFile } from '../lib/side.ts'
import { useApp } from '../lib/store.ts'
import './todos.css'

const FIRST = 20
/** What somebody left in the code for later. Without a frame or a heading of its own. The words lead to the place, and "Do it" only writes a message. */
export function Todos({ sessionId }: { sessionId: string }): ReactNode {
  const [is, setIs] = useState<OpenNotes | string | null>(null), [all, setAll] = useState(false), connected = useApp((s) => s.connected)
  useEffect(() => {
    setIs(null); setAll(false)
    if (!connected) return
    let on = true, busy = false, again = false, t: ReturnType<typeof setTimeout> | undefined
    const ask = (): void => {
      if (busy) { again = true; return }
      busy = true
      client.ask('project.todos', { sessionId }).then((n) => { if (on) setIs(n) }, (e: unknown) => { if (on) setIs((was) => was ?? wrong(e)) }).finally(() => { busy = false; if (again && on) { again = false; later() } })
    }
    // It reads many files, so it waits until nothing more is changed for a moment.
    const later = (): void => { clearTimeout(t); t = setTimeout(ask, 1_500) }
    ask()
    const off = client.on('project.changed', (p) => { if (p.sessionId === sessionId) later() })
    return () => { on = false; clearTimeout(t); off() }
  }, [sessionId, connected])
  if (!is) return null
  if (typeof is === 'string') return <p className="soft">{is}</p>
  if (!is.all.length) return <p className="soft">No open notes in the code.</p>
  const desk = atDesk(), shown = all ? is.all : is.all.slice(0, FIRST)
  return (
    <div className="todos">
      {shown.map((n) => {
        const words = <><b>{n.text || n.kind}</b><small>{n.path.split('/').at(-1)}, line {n.line}{n.kind === 'TODO' ? '' : `, ${n.kind}`}</small></>
        return <div key={`${n.path} ${n.line}`} className="todo">{desk ? <button type="button" className="todo-place" title={n.path} onClick={() => openFile(sessionId, { path: n.path, from: n.line })}>{words}</button> : <span className="todo-place">{words}</span>}<button type="button" className="link" aria-label={`Do it: ${n.text || n.kind}`} onClick={() => putToChat(sessionId, aboutNote(n))}>Do it</button></div>
      })}
      {shown.length < is.all.length ? <button type="button" className="link" onClick={() => setAll(true)}>Show {is.all.length - shown.length} more</button> : is.more && <p className="soft">There are more than these.</p>}
    </div>
  )
}
