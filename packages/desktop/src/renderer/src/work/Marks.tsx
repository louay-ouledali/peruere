import { useState, type ReactNode } from 'react'
import { LABEL_LIMITS, labelsOf } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp } from '../lib/store.ts'
import { ChatsOut } from './Chats.tsx'
import { CollectionPick } from './Collections.tsx'
import './marks.css'

/** What can be done with a chat in the list, as plain words: pin it, put it away, name it. For the menu of its row. */
export function MarkChoices({ sessionId, onDone }: { sessionId: string; onDone: () => void }): ReactNode {
  const s = useApp((x) => x.sessions.find((y) => y.id === sessionId)), [page, setPage] = useState<'labels' | 'collection' | 'file' | null>(null)
  if (!s) return null
  const mark = (change: { pinned?: boolean; archived?: boolean }): void => void attempt(async () => { await client.ask('sessions.mark', { id: sessionId, ...change }); onDone() })
  if (page === 'labels') return <Labels sessionId={sessionId} onDone={onDone} />
  if (page === 'collection') return <CollectionPick sessionId={sessionId} onDone={onDone} />
  if (page === 'file') return <div className="marks"><ChatsOut sessionId={sessionId} /></div>
  return (
    <div className="marks">
      {!s.archived && <button type="button" onClick={() => mark({ pinned: !s.pinned })}>{s.pinned ? 'Take the pin off' : 'Pin at the top'}</button>}
      <button type="button" onClick={() => setPage('labels')}>Labels</button>
      <button type="button" onClick={() => setPage('collection')}>Collection</button>
      {window.bridge.side && <button type="button" onClick={() => setPage('file')}>Save as a file</button>}
      <button type="button" disabled={!s.archived && s.state !== 'idle'} onClick={() => mark({ archived: !s.archived })}>{s.archived ? 'Bring it back' : 'Archive'}</button>
    </div>
  )
}
/** The labels of one chat. Those of other chats are there to choose, a new one is typed. */
export function Labels({ sessionId, onDone }: { sessionId: string; onDone: () => void }): ReactNode {
  const sessions = useApp((s) => s.sessions), has = sessions.find((x) => x.id === sessionId)?.labels ?? [], all = labelsOf(sessions), [text, setText] = useState(''), full = has.length >= LABEL_LIMITS.each
  const set = (labels: string[]): void => void attempt(() => client.ask('sessions.mark', { id: sessionId, labels }))
  // Written another way it is still the same one.
  const add = (): void => { const t = text.trim(); if (!t || full) return; const known = all.find((l) => l.toLowerCase() === t.toLowerCase()) ?? t; if (!has.includes(known)) set([...has, known]); setText('') }
  return (
    <form className="marks" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add(); else onDone() }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone() } }}>
      <input className="field" autoFocus aria-label="A new label" placeholder={full ? `${LABEL_LIMITS.each} are the most` : 'A new label'} disabled={full} maxLength={LABEL_LIMITS.letters} value={text} onChange={(e) => setText(e.target.value)} />
      {all.map((l) => { const on = has.includes(l); return <button key={l} type="button" role="checkbox" aria-checked={on} disabled={!on && full} onClick={() => set(on ? has.filter((x) => x !== l) : [...has, l])}>{l}</button> })}
    </form>
  )
}
/** Above the list: only the chats with this label. Nothing when no chat has one. */
export function LabelLine({ value, onChange }: { value: string | null; onChange: (label: string | null) => void }): ReactNode {
  const all = labelsOf(useApp((s) => s.sessions))
  if (!all.length) return null
  return <div className="label-line" role="group" aria-label="Labels">{all.slice(0, 12).map((l) => <button key={l} type="button" aria-pressed={value === l} onClick={() => onChange(value === l ? null : l)}>{l}</button>)}</div>
}
