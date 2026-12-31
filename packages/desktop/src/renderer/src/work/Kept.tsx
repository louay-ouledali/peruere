import { useEffect, useState, type ReactNode } from 'react'
import { KEPT_LIMITS, type KeptApp } from '@app/shared'
import { client } from '../lib/client.ts'
import { openSide } from '../lib/side.ts'
import { attempt, go, newChat, notify, openSession, useApp } from '../lib/store.ts'
import { when } from '../lib/format.ts'
import { held } from '../lib/holds.ts'
import { writeWords } from '../lib/words.ts'
import { Button, Sure } from '../ui/basics.tsx'
import { Icon, type IconName } from '../ui/Icons.tsx'
import { More } from '../ui/More.tsx'
import { Ways } from '../ui/Shown.tsx'
import './kept.css'

/** The small programs the user keeps, the one opened last first. Only at the computer. */
/** null: not read yet, so nothing can be said to be missing. */
export function useKept(): KeptApp[] | null {
  const [all, setAll] = useState<KeptApp[] | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected || !window.bridge.side) return
    let on = true
    client.ask('kept.list').then((x) => { if (on) setAll(x) }, () => {})
    const off = client.on('kept', (x) => setAll(x))
    return () => { on = false; off() }
  }, [connected])
  return all
}
/** Opens it in the browser beside the chat, where it can run and is cut off from everything else. */
export const openKept = (id: string): Promise<void> => attempt(async () => { const { url } = await client.ask('kept.open', { id }); if (await window.bridge.side!.open(url)) { go('chat'); openSide('browser') } else notify('This could not be opened.') }).then(() => {})

/** Something to begin with. The words are ready, and nothing is sent before somebody says so. */
const FIRST: { icon: IconName; title: string; text: string; ask: string }[] = [
  { icon: 'clock', title: 'A timer', text: 'For work and breaks, with a sound at the end.', ask: 'Make me a small page with a timer for work and breaks. It rings at the end and remembers the times I chose.' },
  { icon: 'plan', title: 'A list for trips', text: 'It remembers what is packed.', ask: 'Make me a small page with a packing list for trips. I can add things and tick them off, and it remembers them.' },
  { icon: 'coin', title: 'What it costs', text: 'Prices with and without tax.', ask: 'Make me a small page that works out prices with and without tax, and remembers my tax rate.' },
]
/** All of them. A click opens one. Without a frame or a heading of its own. */
export function KeptList(): ReactNode {
  const all = useKept()
  if (!all) return null
  if (!all.length) return <><p className="soft">Nothing is kept yet. Ask for one, look at it, and keep it when you like it.</p><Ways all={FIRST.map(({ icon, title, text, ask }) => ({ icon, title, text, go: () => { newChat(); writeWords('new', ask) } }))} /></>
  return <div className="kept">{all.map((a) => <Plate key={a.id} a={a} />)}<button type="button" className="kept-plate kept-new" onClick={() => { newChat(); writeWords('new', 'Make me a small page that ') }}><Icon name="plus" /><b>New program</b></button></div>
}
/** One program. The whole plate opens it, and the small button at its corner has the rest. */
function Plate({ a }: { a: KeptApp }): ReactNode {
  const [does, setDoes] = useState<'name' | 'holds' | 'delete' | null>(null), [name, setName] = useState(a.name), [busy, setBusy] = useState(false), there = useApp((s) => s.sessions.some((x) => x.id === a.sessionId))
  /** What it remembers, once asked for. */
  const [holds, setHolds] = useState('')
  const act = (work: () => Promise<unknown>): void => { setBusy(true); void attempt(async () => { await work(); setDoes(null) }).finally(() => setBusy(false)) }
  if (does === 'name') return (
    <form className="kept-plate" onSubmit={(e) => { e.preventDefault(); if (name.trim()) act(() => client.ask('kept.rename', { id: a.id, name: name.trim() })) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDoes(null) } }}>
      <input className="field" autoFocus aria-label="Name" maxLength={KEPT_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
      <div className="kept-do"><Button type="submit" look="main" small disabled={busy || !name.trim()}>Save</Button><Button look="quiet" small onClick={() => setDoes(null)}>Cancel</Button></div>
    </form>
  )
  if (does === 'delete') return (
    <div className="kept-plate" role="alertdialog" aria-label={`Delete ${a.name}`}>
      <b>Delete {a.name}?</b><small>What it remembers goes too.</small>
      <div className="kept-do"><Button small disabled={busy} onClick={() => act(() => client.ask('kept.remove', { id: a.id }))}>Delete</Button><Button look="quiet" small autoFocus onClick={() => setDoes(null)}>Keep it</Button></div>
    </div>
  )
  return (
    <div className={`kept-plate ${does === 'holds' ? 'open' : ''}`}>
      <button type="button" className="kept-open" onClick={() => void openKept(a.id)}><b>{a.name}</b><small>{a.opened ? `Last opened: ${when(a.opened)}` : 'Not opened yet'}</small></button>
      <More under what={`More for ${a.name}`} items={[
        { name: 'Rename', act: () => { setName(a.name); setDoes('name') } },
        { name: 'What it remembers', act: () => void attempt(async () => { setHolds((await client.ask('kept.data', { id: a.id })).text); setDoes('holds') }) },
        ...(there ? [{ name: 'Go to its chat', act: () => void attempt(() => openSession(a.sessionId!)) }] : []),
        { name: 'Delete', act: () => setDoes('delete') },
      ]} />
      {does === 'holds' && (
        <div className="kept-holds">
          {holds ? <dl tabIndex={0} aria-label="What it remembers">{held(holds).map((x) => <div key={x.name}><dt>{x.name}</dt><dd>{x.value}</dd></div>)}</dl> : <p className="soft">It has not remembered anything yet.</p>}
          <div className="kept-do"><Button small onClick={() => setDoes(null)}>Close</Button>{holds && <Sure link label="Empty it" yes="Forget all of it" disabled={busy} onYes={() => void attempt(async () => { await client.ask('kept.clear', { id: a.id }); setHolds('') })} />}</div>
        </div>
      )}
    </div>
  )
}
