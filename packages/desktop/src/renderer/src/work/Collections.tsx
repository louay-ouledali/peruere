import { useEffect, useState, type ReactNode } from 'react'
import { COLLECTION_LIMITS, type Collection } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, openSession, useApp } from '../lib/store.ts'
import { Button, Sure } from '../ui/basics.tsx'
import { pagesOf } from '../ui/Files.tsx'
import './collections.css'

/** null: not read yet. */
export function useCollections(): Collection[] | null {
  const [all, setAll] = useState<Collection[] | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected) return
    let on = true
    client.ask('collections.list').then((x) => { if (on) setAll(x) }, () => {})
    const off = client.on('collections', setAll)
    return () => { on = false; off() }
  }, [connected])
  return all
}
/** One collection: its instructions, its documents and its chats. */
export function CollectionView({ id, onGone }: { id: string; onGone: () => void }): ReactNode {
  const c = useCollections()?.find((x) => x.id === id), sessions = useApp((s) => s.sessions), [draft, setDraft] = useState<{ name: string; words: string } | null>(null), [busy, setBusy] = useState(false), desk = !!window.bridge.side
  useEffect(() => setDraft(null), [id])
  if (!c) return null
  const now = draft ?? c, act = (work: () => Promise<unknown>): void => { setBusy(true); void attempt(work).finally(() => setBusy(false)) }, chats = sessions.filter((s) => s.collection === id)
  return (
    <div className="collections">
      <form className="collection-new" onSubmit={(e) => { e.preventDefault(); act(async () => { await client.ask('collections.save', { id, name: now.name.trim(), words: now.words }); setDraft(null) }) }}>
        <input className="field" aria-label="Name" maxLength={COLLECTION_LIMITS.name} value={now.name} onChange={(e) => setDraft({ name: e.target.value, words: now.words })} />
        <textarea className="field" aria-label="Instructions" placeholder="What the AI should know or do in all these chats" rows={5} maxLength={COLLECTION_LIMITS.words} value={now.words} onChange={(e) => setDraft({ name: now.name, words: e.target.value })} />
        {draft && <div className="collection-foot"><Button type="submit" small look="main" disabled={busy || !draft.name.trim()}>Save</Button><button type="button" className="link" onClick={() => setDraft(null)}>Cancel</button></div>}
      </form>
      <h3>Documents</h3>
      {c.files.map((f) => <div key={f.id} className="collection-file"><span title={f.name}>{f.name}</span><small>{f.eyes ? 'a picture or a scan, only for models that see' : f.pages ? pagesOf(f.kind, f.pages) : ''}</small><button type="button" className="link" disabled={busy} aria-label={`Take ${f.name} out`} onClick={() => act(() => client.ask('collections.drop', { id, fileId: f.id }))}>Take out</button></div>)}
      <p className="soft">The AI looks things up in them and says where they stand. It gets a copy, so your own file is never changed.</p>
      {desk && <div className="collection-foot"><Button small disabled={busy} onClick={() => act(async () => { const path = await window.bridge.pick('document'); if (path) await client.ask('collections.add', { id, path }) })}>{busy ? 'One moment' : 'Add a document'}</Button></div>}
      <h3>Chats</h3>
      {chats.map((s) => <button key={s.id} type="button" className="collection-row" onClick={() => void attempt(() => openSession(s.id))}><b>{s.title}</b></button>)}
      <div className="collection-foot"><Button small disabled={busy} onClick={() => act(async () => { const s = await client.ask('collections.begin', { id }); await openSession(s.id) })}>New chat</Button>
        <Sure link label="Remove the collection" yes="Remove it with its documents" disabled={busy} title="The chats stay" onYes={() => act(async () => { await client.ask('collections.remove', { id }); onGone() })} /></div>
    </div>
  )
}
/** The collections as words to choose from, and a field for a new one that gets this chat at once. For the menu of a row. */
export function CollectionPick({ sessionId, onDone }: { sessionId: string; onDone: () => void }): ReactNode {
  const all = useCollections(), now = useApp((s) => s.sessions.find((x) => x.id === sessionId)?.collection), [name, setName] = useState(''), [busy, setBusy] = useState(false)
  const put = (id: () => Promise<string | null>): void => { setBusy(true); void attempt(async () => { await client.ask('collections.put', { sessionId, id: await id() }); onDone() }).finally(() => setBusy(false)) }
  return (
    <form className="marks" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (n && !busy) put(async () => (await client.ask('collections.save', { name: n, words: '' })).id) }}>
      <input className="field" autoFocus aria-label="A new collection" placeholder="A new collection" maxLength={COLLECTION_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />
      {all?.map((c) => <button key={c.id} type="button" role="checkbox" aria-checked={c.id === now} disabled={busy} onClick={() => put(async () => (c.id === now ? null : c.id))}>{c.name}</button>)}
      {all && !all.length && <p>Chats in a collection share instructions and documents. They stand beside the chat.</p>}
    </form>
  )
}
