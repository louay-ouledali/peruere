import { useEffect, useState, type ReactNode } from 'react'
import type { UsePlace, Uses as Found } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { atDesk, openFile } from '../lib/side.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import './uses.css'

const FIRST = 100
const keyOf = (u: UsePlace): string => `${u.path}:${u.line}:${u.col}`
/** All places of a name, and a new name for all of them in one step. `path` and `line`: where the user saw it. `onDone` comes with the new name. */
export function Uses({ sessionId, name, path, line, onDone }: { sessionId: string; name: string; path?: string; line?: number; onDone?: (to: string) => void }): ReactNode {
  const [is, setIs] = useState<Found | string | null>(null), [to, setTo] = useState(''), [not, setNot] = useState<ReadonlySet<string>>(new Set()), [all, setAll] = useState(false), [clash, setClash] = useState<string[] | null>(null), [busy, setBusy] = useState(false), [why, setWhy] = useState(''), [turn, setTurn] = useState({ n: 0, code: false }), connected = useApp((s) => s.connected)
  useEffect(() => { setTo(''); setWhy('') }, [sessionId, name, path, line])
  useEffect(() => {
    setIs(null); setNot(new Set()); setAll(false); setClash(null)
    if (!connected) return
    let on = true
    client.ask('project.uses', { sessionId, name, ...(path ? { path } : {}), ...(line ? { line } : {}), ...(turn.code ? { code: true } : {}) }).then((u) => { if (on) setIs(u) }, (e: unknown) => { if (on) setIs(wrong(e)) })
    return () => { on = false }
  }, [sessionId, name, path, line, turn, connected])
  const again = (code = turn.code): void => setTurn((t) => ({ n: t.n + 1, code }))
  if (!is) return <p className="soft" role="status">Looking for {name}</p>
  if (typeof is === 'string') return <div className="uses"><p className="soft">{is}</p><button type="button" className="link" onClick={() => again()}>Look again</button></div>
  // With every place taken out the field stays, or it would jump away under the hand.
  const desk = atDesk(), words = is.by === 'words', kept = is.all.filter((u) => !not.has(keyOf(u))), shown = all ? is.all : is.all.slice(0, FIRST), files = new Set(is.all.map((u) => u.path)).size, can = desk && !is.stuck && !is.more && is.all.length > 0
  const go = (sure = false): void => {
    setBusy(true); setWhy('')
    client.ask('project.rename', { sessionId, name, to: to.trim(), marks: is.marks, ...(is.from ? { from: { path: is.from.path, line: is.from.line, col: is.from.col } } : {}), ...(words && not.size ? { without: is.all.filter((u) => not.has(keyOf(u))).map(({ path, line, col }) => ({ path, line, col })) } : {}), ...(sure ? { sure: true } : {}) }).then((r) => {
      if (r.clash) return setClash(r.clash)
      notify(`${name} is now ${to.trim()} in ${r.places} ${r.places === 1 ? 'place' : 'places'} of ${r.files} ${r.files === 1 ? 'file' : 'files'}.`, r.taken ? { name: 'Take it back', run: () => void attempt(() => client.ask('project.return', { sessionId, taken: r.taken! })) } : null)
      if (onDone) onDone(to.trim()); else again()
    }, (e: unknown) => setWhy(wrong(e))).finally(() => setBusy(false))
  }
  return (
    <div className="uses">
      {is.all.length ? <p><b>{name}</b> stands in {is.all.length} {is.all.length === 1 ? 'place' : 'places'} of {files} {files === 1 ? 'file' : 'files'}.</p> : <p className="soft">{name} stands nowhere in the files of this project.</p>}
      {is.why && <p className="soft">{is.why}</p>}
      {words && is.all.length > 0 && <div className="soft said"><span>Only the word was looked for, so a place can mean something else.{can ? ' Take out what shall stay.' : ''}</span>{is.can && <button type="button" className="link" title="It runs the TypeScript that is installed in this project" onClick={() => again(true)}>Ask its TypeScript</button>}</div>}
      {can && (
        <form onSubmit={(e) => { e.preventDefault(); if (to.trim() && to.trim() !== name && kept.length && !busy) go(!!clash) }}>
          <input className="field" aria-label={`New name for ${name}`} placeholder="New name" value={to} maxLength={200} spellCheck={false} autoCapitalize="off" autoComplete="off" onChange={(e) => { setTo(e.target.value); setClash(null); setWhy('') }} />
          <Button type="submit" small look="main" disabled={busy || !kept.length || !to.trim() || to.trim() === name}>{busy ? 'Changing' : clash ? 'Change it all the same' : `Change ${kept.length} ${kept.length === 1 ? 'place' : 'places'}`}</Button>
        </form>
      )}
      {clash && <p role="status">{to.trim()} stands already in {clash.slice(0, 3).map((f) => f.split('/').at(-1)).join(', ')}{clash.length > 3 ? ` and ${clash.length - 3} more` : ''}. Afterwards nobody can tell the two apart.</p>}
      {why && <p role="status">{why} <button type="button" className="link alone" onClick={() => { setWhy(''); again() }}>Look again</button></p>}
      <div className="uses-all">
        {shown.map((u, i) => {
          const key = keyOf(u), row = <><code>{u.text}</code><small>{u.line}</small></>
          return (
            <div key={key}>
              {shown[i - 1]?.path !== u.path && <h4 title={u.path}>{u.path}</h4>}
              <div className="use">
                {words && can && <input type="checkbox" aria-label={`Change line ${u.line} of ${u.path}`} checked={!not.has(key)} onChange={() => setNot((was) => { const next = new Set(was); if (!next.delete(key)) next.add(key); return next })} />}
                {desk ? <button type="button" className="use-place" onClick={() => openFile(sessionId, { path: u.path, from: u.line, find: name })}>{row}</button> : <span className="use-place">{row}</span>}
              </div>
            </div>
          )
        })}
      </div>
      {shown.length < is.all.length ? <button type="button" className="link" onClick={() => setAll(true)}>Show {is.all.length - shown.length} more</button> : is.more && <p className="soft">There are more than these, too many to change at once.</p>}
      {is.left.length > 0 && <p className="soft" title={is.left.join('\n')}>The word also stands in {is.left.slice(0, 3).map((f) => f.split('/').at(-1)).join(', ')}{is.left.length > 3 ? ` and ${is.left.length - 3} more` : ''}. That stays as it is, because it means something else there or Git ignores the file.</p>}
    </div>
  )
}
