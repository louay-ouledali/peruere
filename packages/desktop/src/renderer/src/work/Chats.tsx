import { useState, type ReactNode } from 'react'
import { BRAND, FROM_WORDS, type FoundChats, type PaperKind } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button, Row } from '../ui/basics.tsx'
import { PAPERS, savePaper } from './paper.ts'
import './marks.css'

const chats = (n: number): string => (n === 1 ? 'One chat' : `${n} chats`), SHOWN = 300
/** Chats out of a file of ChatGPT, Claude or this app. The user picks the file, sees what is in it and takes what they want. Only at the computer. */
export function ChatsIn(): ReactNode {
  const [found, setFound] = useState<FoundChats | null>(null), [off, setOff] = useState<ReadonlySet<string>>(new Set()), [words, setWords] = useState(''), [busy, setBusy] = useState(false)
  const act = (work: () => Promise<void>): void => { setBusy(true); void attempt(work).finally(() => setBusy(false)) }
  const pick = (): void => act(async () => { const path = await window.bridge.pick('chats'); if (path) { setFound(await client.ask('chats.read', { path })); setOff(new Set()); setWords('') } })
  const row = (below?: ReactNode): ReactNode => <Row title="Chats from ChatGPT or Claude" text={`The export as it came, or a file with chats of ${BRAND.name}. It is read here, and nothing leaves this computer.`} {...(below ? { below } : {})}>{!below && <Button small disabled={busy} onClick={pick}>{busy ? 'Reading' : 'Choose a file'}</Button>}</Row>
  if (!found) return row()
  const fresh = found.chats.filter((c) => !c.there), there = found.chats.length - fresh.length, w = words.trim().toLowerCase(), shown = fresh.filter((c) => !w || c.title.toLowerCase().includes(w)), ids = fresh.filter((c) => !off.has(c.id)).map((c) => c.id)
  // With all of them off, a click takes all that are shown.
  const flip = (): void => setOff((was) => { const next = new Set(was), on = shown.some((c) => !was.has(c.id)); for (const c of shown) if (on) next.add(c.id); else next.delete(c.id); return next })
  const take = (): void => act(async () => { const { taken } = await client.ask('chats.take', { token: found.token, ids }); setFound(null); notify(`${chats(taken)} ${taken === 1 ? 'is' : 'are'} in the list now.`) })
  return row(
    <div className="chats-in">
      <p>{chats(found.chats.length)} from {FROM_WORDS[found.from]}{there ? `, ${there} of them here already` : ''}{found.left ? `. ${found.left} more had no words in them` : ''}.</p>
      {fresh.length > 0 && <>
        {fresh.length > 12 && <input className="field" aria-label="Look for a chat" placeholder="Look for a chat" value={words} onChange={(e) => setWords(e.target.value)} />}
        <div className="chats-in-list">{shown.slice(0, SHOWN).map((c) => <label key={c.id}><input type="checkbox" checked={!off.has(c.id)} onChange={() => setOff((was) => { const next = new Set(was); if (!next.delete(c.id)) next.add(c.id); return next })} /><span title={c.title}>{c.title}</span><em>{new Date(c.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</em></label>)}</div>
        {shown.length > SHOWN && <p>{shown.length - SHOWN} more are not shown. They count too.</p>}
      </>}
      <div className="chats-in-foot">
        {fresh.length > 0 && <Button small look="main" disabled={busy || !ids.length} onClick={take}>{busy ? 'Bringing them in' : `Bring in ${ids.length}`}</Button>}
        {fresh.length > 1 && <Button small look="quiet" onClick={flip}>{shown.some((c) => !off.has(c.id)) ? 'None' : 'All'}</Button>}
        <Button small look="quiet" disabled={busy} onClick={() => setFound(null)}>{fresh.length ? 'Cancel' : 'Close'}</Button>
      </div>
    </div>
  )
}
/** Saves chats into a file: this one, or without `sessionId` all of them. */
export function ChatsOut({ sessionId }: { sessionId?: string }): ReactNode {
  const title = useApp((s) => s.sessions.find((x) => x.id === sessionId)?.title), name = (sessionId ? title : `${BRAND.name} chats`)?.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim() || 'Chat'
  const save = (as: 'text' | 'file'): void => void attempt(async () => { const path = await window.bridge.saveAs(`${name}.${as === 'text' ? 'md' : 'json'}`); if (!path) return; const r = await client.ask('chats.write', { path, as, ...(sessionId ? { ids: [sessionId] } : {}) }); notify(`${chats(r.chats)} saved.`) })
  const [busy, setBusy] = useState<PaperKind | null>(null), paper = (as: PaperKind): void => { setBusy(as); void savePaper(sessionId!, as).finally(() => setBusy(null)) }
  if (!sessionId) return <Row title="Only the chats" text={`As text to read, or as a file that ${BRAND.name} can bring in again.`}><Button small onClick={() => save('text')}>As text</Button><Button small onClick={() => save('file')}>As a file</Button></Row>
  return <>{PAPERS.map((p) => <button key={p.as} type="button" role="menuitem" disabled={!!busy} onClick={() => paper(p.as)}>{busy === p.as ? 'One moment' : p.name}</button>)}<button type="button" role="menuitem" onClick={() => save('text')}>Text</button><button type="button" role="menuitem" onClick={() => save('file')}>A file to bring in again</button></>
}
