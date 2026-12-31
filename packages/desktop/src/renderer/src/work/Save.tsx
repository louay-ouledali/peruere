import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Branches, Saved, SaveLook } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { useChanges } from './Changes.tsx'
import './save.css'

/** Saves the project as a commit on this computer. Without a frame or a heading of its own. The model proposes a name while the user already sees one. */
export function SaveProject({ sessionId, onDone, onClose }: { sessionId: string; onDone: (saved: Saved) => void; onClose: () => void }): ReactNode {
  const [look, setLook] = useState<SaveLook | null>(null), [title, setTitle] = useState(''), [also, setAlso] = useState<string[]>([]), [name, setName] = useState(''), [mail, setMail] = useState(''), [busy, setBusy] = useState(false), wrote = useRef(false), changes = useChanges(sessionId)
  useEffect(() => { let on = true; client.ask('project.look', { sessionId }).then((l) => { if (!on) return; setLook(l); if (!wrote.current) setTitle((t) => t || l.title) }, () => { if (on) setLook((l) => l ?? { files: 0, held: [], title: '', problem: 'The app can\'t look at this project now.' }) }); return () => { on = false } }, [sessionId, changes])
  // Asked once. What the user writes meanwhile stays.
  useEffect(() => { let on = true; client.ask('project.name', { sessionId }).then((r) => { if (on && !wrote.current) setTitle(r.title) }, () => {}); return () => { on = false } }, [sessionId])
  if (!look) return null
  if (look.problem) return <p className="soft">{look.problem}</p>
  const count = look.files + also.length, ready = !!title.trim() && count > 0 && (!look.nobody || (!!name.trim() && /^[^\s@]+@[^\s@]+$/.test(mail.trim())))
  const save = (): void => { if (!ready || busy) return; setBusy(true); void attempt(async () => { onDone(await client.ask('project.save', { sessionId, title: title.trim(), ...(also.length ? { also } : {}), ...(look.nobody ? { person: { name: name.trim(), mail: mail.trim() } } : {}) })) }).finally(() => setBusy(false)) }
  return (
    <form className="save" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }} onSubmit={(e) => { e.preventDefault(); save() }}>
      <label><span>What is different</span><input className="field" autoFocus maxLength={2_000} value={title} onChange={(e) => { wrote.current = true; setTitle(e.target.value) }} /></label>
      {look.nobody && <div className="save-two"><label><span>Your name</span><input className="field" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></label><label><span>Your mail address</span><input className="field" type="email" maxLength={200} value={mail} onChange={(e) => setMail(e.target.value)} /></label></div>}
      {look.held.length > 0 && <fieldset><legend>These may hold a password or a key, so they stay out.</legend>{look.held.map((h) => <label key={h.path}><input type="checkbox" checked={also.includes(h.path)} onChange={(e) => setAlso(e.target.checked ? [...also, h.path] : also.filter((p) => p !== h.path))} /><span>Save {h.path} too</span></label>)}</fieldset>}
      <div className="save-foot"><Button type="submit" look="main" small disabled={!ready || busy}>Save</Button><span>{count === 1 ? 'One file' : `${count} files`}{look.branch ? `, on ${look.branch}` : ''}. It stays on this computer.</span></div>
    </form>
  )
}

/** The branches of the project: going to one, or making a new one from here. */
export function BranchList({ sessionId, onDone }: { sessionId: string; onDone: () => void }): ReactNode {
  const [is, setIs] = useState<Branches | null>(null), [fresh, setFresh] = useState(''), [busy, setBusy] = useState(false), changes = useChanges(sessionId)
  useEffect(() => { let on = true; client.ask('project.branches', { sessionId }).then((b) => { if (on) setIs(b) }, () => { if (on) setIs({ all: [], problem: 'The app can\'t look at the branches now.' }) }); return () => { on = false } }, [sessionId, changes])
  if (!is) return null
  const go = (name: string, make = false): void => { setBusy(true); void attempt(async () => { await client.ask('project.branch', { sessionId, name, ...(make ? { make } : {}) }); onDone() }).finally(() => setBusy(false)) }
  return (
    <div className="branches">
      {is.problem && <p>{is.problem}</p>}
      {is.all.map((b) => <button key={b.name} type="button" aria-current={b.now ? 'true' : undefined} disabled={busy || (!!is.problem && !b.now)} onClick={() => { if (b.now) onDone(); else go(b.name) }}><b>{b.name}</b><small>{b.now ? 'You are here' : b.title}</small></button>)}
      {is.make && <form onSubmit={(e) => { e.preventDefault(); if (fresh.trim() && !busy) go(fresh.trim(), true) }}><input className="field" aria-label="Name of a new branch" placeholder="Name of a new branch" spellCheck={false} maxLength={200} value={fresh} onChange={(e) => setFresh(e.target.value.replace(/\s/g, '-'))} /><Button type="submit" small disabled={busy || !fresh.trim()}>Make it</Button></form>}
    </div>
  )
}
