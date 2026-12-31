import { useEffect, useState, type ReactNode } from 'react'
import { LABEL_LIMITS, labelsOf, type Collection, type Session } from '@app/shared'
import { client } from '@desk/lib/client.ts'
import { attempt, useParts } from '@desk/lib/store.ts'
import { Button } from '@desk/ui/basics.tsx'
import { Item } from './ui.tsx'

/** Keeps the list of chats in order: a pin, labels, a collection, or out of the way. The same words as on the computer. */
export function Marks({ session: s, onDone }: { session: Session; onDone: () => void }): ReactNode {
  const { sessions, connected } = useParts('sessions', 'connected'), [page, setPage] = useState<'labels' | 'collection' | null>(null), [text, setText] = useState(''), [all, setAll] = useState<Collection[]>([])
  useEffect(() => { if (connected) client.ask('collections.list').then(setAll, () => {}) }, [connected])
  const mark = (change: { pinned?: boolean; archived?: boolean; labels?: string[] }, done = true): void => void attempt(async () => { await client.ask('sessions.mark', { id: s.id, ...change }); if (done) onDone() })
  if (page === 'collection') return <>{all.map((c) => <Item key={c.id} title={c.name} on={s.collection === c.id} disabled={!connected} onClick={() => void attempt(async () => { await client.ask('collections.put', { sessionId: s.id, id: s.collection === c.id ? null : c.id }); onDone() })} />)}</>
  if (page === 'labels') {
    const has = s.labels ?? [], known = labelsOf(sessions), full = has.length >= LABEL_LIMITS.each
    // Written another way it is still the same one.
    const add = (): void => { const t = text.trim(), l = known.find((k) => k.toLowerCase() === t.toLowerCase()) ?? t; if (l && !full && !has.includes(l)) mark({ labels: [...has, l] }, false); setText('') }
    return <>
      {known.map((l) => <Item key={l} title={l} on={has.includes(l)} disabled={!connected || (full && !has.includes(l))} onClick={() => mark({ labels: has.includes(l) ? has.filter((x) => x !== l) : [...has, l] }, false)} />)}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); add() }}><input className="field" aria-label="A new label" placeholder={full ? `${LABEL_LIMITS.each} are the most` : 'A new label'} disabled={full} maxLength={LABEL_LIMITS.letters} value={text} onChange={(e) => setText(e.target.value)} />{text.trim() && <Button type="submit" look="main" disabled={!connected || full}>Add</Button>}</form>
    </>
  }
  return <>
    {!s.archived && <Item title={s.pinned ? 'Take the pin off' : 'Pin at the top'} disabled={!connected} onClick={() => mark({ pinned: !s.pinned })} />}
    <Item title="Labels" {...(s.labels?.length ? { text: s.labels.join(', ') } : {})} disabled={!connected} onClick={() => setPage('labels')} />
    {all.length > 0 && <Item title="Collection" {...(s.collection ? { text: all.find((c) => c.id === s.collection)?.name } : {})} disabled={!connected} onClick={() => setPage('collection')} />}
    <Item title={s.archived ? 'Bring it back' : 'Archive'} disabled={!connected || (!s.archived && s.state !== 'idle')} onClick={() => mark({ archived: !s.archived })} />
  </>
}
