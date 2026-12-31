import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { ChangePiece, Commit, CommitLook, FileChanges, LineOrigin } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { languageOf } from '../lib/paint.ts'
import { atDesk, openFile } from '../lib/side.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Sure } from '../ui/basics.tsx'
import { Painted } from '../ui/Painted.tsx'
import { openCommit, usePast } from './past.ts'
import './changes.css'
import './history.css'

/** The day, with the year when it is another one. */
function dayOf(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}
const many = (n: number): string => (n === 1 ? '1 file' : `${n.toLocaleString()} files`)

/** What was saved in the project, commit by commit. Without a frame or a heading of its own. */
export function History({ sessionId }: { sessionId: string }): ReactNode {
  const [all, setAll] = useState<{ commits: Commit[]; next?: string } | string | null>(null), [busy, setBusy] = useState(false), open = usePast((s) => s.open[sessionId]), connected = useApp((s) => s.connected), turn = useRef(0)
  const ask = useCallback((): void => {
    const mine = ++turn.current
    client.ask('project.history', { sessionId }).then((h) => {
      // Older pages stay as long as nothing new was saved.
      if (mine === turn.current) setAll((was) => (was && typeof was === 'object' && was.commits[0]?.id === h.commits[0]?.id && was.commits.length > h.commits.length ? was : h))
    }, (e: unknown) => { if (mine === turn.current) setAll((was) => was ?? wrong(e)) })
  }, [sessionId])
  useEffect(() => {
    setAll(null)
    if (!connected) return
    ask()
    const off = client.on('project.changed', (p) => { if (p.sessionId === sessionId) ask() })
    window.addEventListener('focus', ask)
    return () => { turn.current++; off(); window.removeEventListener('focus', ask) }
  }, [sessionId, connected, ask])
  if (!all) return null
  if (typeof all === 'string') return <p className="soft">{all}</p>
  const older = (): void => {
    if (!all.next || busy) return
    setBusy(true)
    const mine = turn.current, after = all.next
    void attempt(async () => { const h = await client.ask('project.history', { sessionId, after }); if (mine === turn.current) setAll((was) => (was && typeof was === 'object' && was.next === after ? { commits: [...was.commits, ...h.commits], ...(h.next ? { next: h.next } : {}) } : was)) }).finally(() => setBusy(false))
  }
  return (
    <div className="history">
      {open && !all.commits.some((c) => c.id === open) && <section className="history-one"><button type="button" className="link" onClick={() => openCommit(sessionId, null)}>All commits</button><OneCommit key={open} id={open} sessionId={sessionId} named onBack={ask} /></section>}
      {!all.commits.length && <p className="soft">Nothing was saved in this project yet.</p>}
      {all.commits.map((c) => (
        <section key={c.id}>
          <button type="button" className="history-row" aria-expanded={open === c.id} onClick={() => openCommit(sessionId, open === c.id ? null : c.id)}><b title={c.title}>{c.title}</b><small>{[c.who, dayOf(c.at), many(c.files)].filter(Boolean).join(', ')}</small></button>
          {open === c.id && <OneCommit id={c.id} sessionId={sessionId} onBack={ask} />}
        </section>
      ))}
      {all.next && <button type="button" className="link" disabled={busy} onClick={older}>Show older ones</button>}
    </div>
  )
}

function OneCommit({ id, sessionId, named, onBack }: { id: string; sessionId: string; /** Its name isn't above it already. */ named?: boolean; onBack: () => void }): ReactNode {
  const [is, setIs] = useState<CommitLook | string | null>(null), [file, setFile] = useState<string | null>(null), [busy, setBusy] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => { let on = true; client.ask('project.commit', { sessionId, id }).then((c) => { if (on) { setIs(c); if (c.files.length === 1) setFile(c.files[0]!.file.path) } }, (e: unknown) => { if (on) setIs(wrong(e)) }); return () => { on = false } }, [sessionId, id])
  const there = is !== null
  // A line of a file led here, so it comes into sight.
  useEffect(() => { if (there) box.current?.scrollIntoView({ block: 'nearest' }) }, [there])
  if (!is) return null
  if (typeof is === 'string') return <p className="soft">{is}</p>
  const back = (): void => { setBusy(true); void attempt(async () => { const r = await client.ask('project.revert', { sessionId, id }); openCommit(sessionId, r.sha); onBack() }).finally(() => setBusy(false)) }
  return (
    <div className="history-commit" ref={box}>
      {named && <p className="history-name"><b>{is.title}</b><small>{[is.who, dayOf(is.at)].filter(Boolean).join(', ')}</small></p>}
      {is.text && <p className="history-text">{is.text}</p>}
      {is.files.map((f) => <PastFile key={f.file.path} f={f} id={id} sessionId={sessionId} open={file === f.file.path} onOpen={() => setFile(file === f.file.path ? null : f.file.path)} />)}
      {is.more > 0 && <p className="soft">{is.more.toLocaleString()} more files are in this commit.</p>}
      {is.outside > 0 && <p className="soft">{many(is.outside)} of it lie outside of this folder.</p>}
      {is.stays ? <p className="soft">{is.stays}</p> : <div className="changed-foot"><Sure link disabled={busy} label="Take this commit back" say="A new commit undoes it." yes="Take it back" onYes={back} /></div>}
    </div>
  )
}

const KIND = { added: 'new', changed: '', deleted: 'deleted' }, ONLY = { binary: 'not text', large: 'too large to show', closed: 'stays closed' }
function PastFile({ f, id, sessionId, open, onOpen }: { f: FileChanges; id: string; sessionId: string; open: boolean; onOpen: () => void }): ReactNode {
  const { file } = f, cut = file.path.lastIndexOf('/') + 1, [late, setLate] = useState<ChangePiece[] | string | null>(null), waits = open && !file.only && !f.pieces.length && file.added + file.removed > 0
  useEffect(() => { if (!waits) return; let on = true; client.ask('project.commit', { sessionId, id, path: file.path }).then((c) => { if (on) setLate(c.files[0]?.file.only ? 'This file can’t be shown.' : c.files[0]?.pieces ?? []) }, (e: unknown) => { if (on) setLate(wrong(e)) }); return () => { on = false } }, [waits, sessionId, id, file.path])
  const row = <><span><b>{file.path.slice(cut)}</b>{cut > 0 && <small>{file.path.slice(0, cut - 1)}</small>}</span><em>{[KIND[file.kind], file.only ? ONLY[file.only] : [file.added ? `+${file.added}` : '', file.removed ? `-${file.removed}` : ''].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</em></>, pieces = f.pieces.length ? f.pieces : late
  if (file.only) return <div className="changed-row">{row}</div>
  return (
    <section className="changed-file">
      <button type="button" className="changed-row" aria-expanded={open} title={file.path} onClick={onOpen}>{row}</button>
      {open && <>
        {typeof pieces === 'string' ? <p className="soft">{pieces}</p> : pieces?.map((p) => <Lines key={p.id} p={p} path={file.path} />)}
        {!waits && !f.pieces.length && <p className="soft">No line of it is different.</p>}
        {file.kind !== 'deleted' && atDesk() && <div className="changed-foot"><button type="button" className="link" onClick={() => openFile(sessionId, { path: file.path })}>Open the file as it is now</button></div>}
      </>}
    </section>
  )
}
const PART = 200
/** Lines to read, and nothing more. In parts, so a long file isn't drawn all at once. */
function Lines({ p, path }: { p: ChangePiece; path: string }): ReactNode {
  let was = p.was, is = p.is
  const rows = p.lines.map((l) => ({ ...l, n: l.sign === '-' ? was : is, _: l.sign !== '+' ? was++ : 0, __: l.sign !== '-' ? is++ : 0 })), of = languageOf(path)
  return (
    <div className="diff history-lines" tabIndex={0} role="group" aria-label={`Lines of ${path}`}><div>{Array.from({ length: Math.ceil(rows.length / PART) }, (_, k) => (
      <div key={k} className="history-part" style={{ containIntrinsicHeight: `auto ${Math.min(PART, rows.length - k * PART) * 21}px` }}>{rows.slice(k * PART, (k + 1) * PART).map((l, i) => <div key={i} role="row" className={l.sign === '+' ? 'added' : l.sign === '-' ? 'removed' : undefined}><span>{l.n}</span><i>{l.sign}</i><code>{l.sign === '-' ? l.text || ' ' : <Painted text={l.text || ' '} of={of} />}</code></div>)}</div>
    ))}</div></div>
  )
}

/** One quiet line below a picked line: which commit it comes from. Asked only for the line that is picked. `onOpen` brings the history into sight. */
export function LineFrom({ sessionId, path, line, onOpen }: { sessionId: string; path: string; line: number; onOpen: () => void }): ReactNode {
  const [is, setIs] = useState<{ of: string; from: LineOrigin } | null>(null), of = `${path} ${line}`
  // Whoever walks through the lines with the keys doesn't ask for each of them.
  useEffect(() => { let on = true; const t = setTimeout(() => void client.ask('project.line', { sessionId, path, line }).then((from) => { if (on) setIs({ of, from }) }, () => { if (on) setIs(null) }), 200); return () => { on = false; clearTimeout(t) } }, [sessionId, path, line, of])
  if (is?.of !== of) return <p className="line-from" />
  const { from, bare } = is.from
  if (bare) return null
  return <p className="line-from">{from ? <><button type="button" className="link" title={from.title} onClick={() => { openCommit(sessionId, from.id); onOpen() }}>{from.title}</button><span>{[from.who, dayOf(from.at)].filter(Boolean).join(', ')}</span></> : 'This line isn’t saved yet.'}</p>
}
