import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { aboutLines, type ChangedFile, type ChangePiece, type FileChanges, type PieceDeed, type ProjectChanges } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp } from '../lib/store.ts'
import { languageOf } from '../lib/paint.ts'
import { openFile } from '../lib/side.ts'
import { Button } from '../ui/basics.tsx'
import { Painted } from '../ui/Painted.tsx'
import './changes.css'

/** Several parts of the window ask at the same moment, and comparing a large project takes a while. One answer is for all of them. */
const asked = new Map<string, { at: number; all: Promise<ProjectChanges | null> }>()
function lookOnce(sessionId: string): Promise<ProjectChanges | null> {
  const was = asked.get(sessionId), now = performance.now()
  if (was && now - was.at < 50) return was.all
  const all = client.ask('project.changes', { sessionId })
  asked.set(sessionId, { at: now, all })
  return all
}
/** What is different in the project of this chat. Kept fresh while somebody looks at it. undefined: not known yet, null: nothing to compare with. */
export function useChanges(sessionId: string | null | undefined): ProjectChanges | null | undefined {
  const [got, setGot] = useState<{ id: string; all: ProjectChanges | null } | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!sessionId || !connected) return
    let on = true, busy = false, again = false
    const ask = (): void => {
      if (busy) { again = true; return }
      busy = true
      lookOnce(sessionId).then((all) => { if (on) setGot({ id: sessionId, all }) }, () => { if (on) setGot((g) => g ?? { id: sessionId, all: null }) }).finally(() => { busy = false; if (again && on) { again = false; ask() } })
    }
    ask()
    const off = client.on('project.changed', (p) => { if (p.sessionId === sessionId) ask() })
    window.addEventListener('focus', ask)
    return () => { on = false; off(); window.removeEventListener('focus', ask) }
  }, [sessionId, connected])
  return got && got.id === sessionId ? got.all : undefined
}

/** Which lines of a file are new or different, and above which ones something was taken out. */
export function linesOf(pieces: ChangePiece[]): { fresh: Set<number>; less: Set<number> } {
  const fresh = new Set<number>(), less = new Set<number>()
  for (const p of pieces) {
    let is = p.is, gone = false, came = false
    const end = (): void => { if (gone && !came) less.add(is); gone = came = false }
    for (const l of p.lines) if (l.sign === '+') { fresh.add(is++); came = true } else if (l.sign === '-') gone = true; else { end(); is++ }
    end()
  }
  return { fresh, less }
}
/** What is different in one file, for whoever reads it. `file` is missing when nothing is. In a new file nothing is marked, because all of it is new. */
export function useOwnChange(sessionId: string, path: string): { file?: ChangedFile; fresh: Set<number>; less: Set<number> } {
  const file = useChanges(sessionId)?.files.find((f) => f.path === path), [lines, setLines] = useState(NO_LINES)
  useEffect(() => {
    if (!file || file.only || file.kind !== 'changed') { setLines(NO_LINES); return }
    let on = true
    client.ask('project.change', { sessionId, path }).then((c) => { if (on) setLines(linesOf(c.pieces)) }, () => { if (on) setLines(NO_LINES) })
    return () => { on = false }
  }, [file, sessionId, path])
  return { ...(file ? { file } : {}), ...lines }
}
const NO_LINES = { fresh: new Set<number>(), less: new Set<number>() }
/** Such as "new" or "+3 -1". */
export const changeWords = (f: ChangedFile): string => [KIND[f.kind], f.only ? ONLY[f.only] : [f.added ? `+${f.added}` : '', f.removed ? `-${f.removed}` : ''].filter(Boolean).join(' ')].filter(Boolean).join(', ')
const KIND: Record<ChangedFile['kind'], string> = { added: 'new', changed: '', deleted: 'deleted' }, ONLY = { binary: 'not text', large: 'too large to show', closed: 'stays closed' }

/** All changes, file by file. Without a frame or a heading of its own. A click on a file shows its pieces, a click on a line lets the user say something about it. */
export function Changes({ sessionId, only }: { sessionId: string; /** Just this file, already open. */ only?: string }): ReactNode {
  const all = useChanges(sessionId), files = all?.files.filter((f) => !only || f.path === only) ?? [], [open, setOpen] = useState<string | null>(only ?? null), [taken, setTaken] = useState<{ id: string; path: string } | null>(null)
  useEffect(() => { setOpen(only ?? null); setTaken(null) }, [sessionId, only])
  if (all === undefined) return null
  if (!all) return <p className="soft">There is nothing to compare with here.</p>
  const back = (): void => { const t = taken; setTaken(null); if (t) void attempt(() => client.ask('project.return', { sessionId, taken: t.id })) }
  return (
    <div className={`project-changes ${only ? 'only' : ''}`}>
      <p className="changes-from">{!files.length ? 'Nothing is different.' : all.from === 'git' ? 'Since the last commit' : 'Since this chat began'}{all.branch ? `, on ${all.branch}` : ''}</p>
      {files.map((f) => <File key={f.path} f={f} sessionId={sessionId} open={open === f.path} onOpen={() => setOpen(open === f.path ? null : f.path)} onTaken={(id) => setTaken({ id, path: f.path })} alone={!!only} />)}
      {all.more > 0 && !only && <p className="soft">{all.more} more files are different.</p>}
      {taken && <div className="changes-taken said" role="status"><span>Taken back in {taken.path.split('/').at(-1)}.</span><button type="button" className="link" onClick={back}>Bring it back</button></div>}
    </div>
  )
}

function File({ f, sessionId, open, onOpen, onTaken, alone }: { /** The reader shows it, so its name stands above it already. */ alone: boolean; f: ChangedFile; sessionId: string; open: boolean; onOpen: () => void; onTaken: (id: string) => void }): ReactNode {
  const [is, setIs] = useState<FileChanges | null>(null), [busy, setBusy] = useState(false), shut = f.only === 'closed', cut = f.path.lastIndexOf('/') + 1
  // `f` is another object after each fresh look, and then this is read again.
  useEffect(() => { if (!open || shut) return; let on = true; client.ask('project.change', { sessionId, path: f.path }).then((c) => { if (on) setIs(c) }, () => { if (on) setIs(null) }); return () => { on = false } }, [open, shut, sessionId, f])
  const act = useCallback((deed: PieceDeed, piece?: string): void => {
    if (!is) return
    setBusy(true)
    void attempt(async () => {
      const r = await client.ask('project.piece', { sessionId, path: f.path, mark: is.mark, do: deed, ...(piece ? { piece } : {}) })
      if (r.taken) onTaken(r.taken)
      setIs(await client.ask('project.change', { sessionId, path: f.path }).catch(() => null))
    }).finally(() => setBusy(false))
  }, [is, sessionId, f.path, onTaken])
  const row = <><span><b>{f.path.slice(cut)}</b>{cut > 0 && <small>{f.path.slice(0, cut - 1)}</small>}</span><em>{[KIND[f.kind], f.only ? ONLY[f.only] : [f.added ? `+${f.added}` : '', f.removed ? `-${f.removed}` : ''].filter(Boolean).join(' '), f.kept ? 'kept' : ''].filter(Boolean).join(', ')}</em></>
  return (
    <section className={`changed-file${f.kept ? ' kept' : ''}`}>
      {alone ? null : shut ? <div className="changed-row">{row}</div> : <button type="button" className="changed-row" aria-expanded={open} title={f.path} onClick={onOpen}>{row}</button>}
      {open && !shut && is && <>
        {!is.pieces.length && f.kind === 'changed' && !f.only && <p className="soft">The words in it are the same. Only how its lines end is different.</p>}
        {is.pieces.map((p) => <Piece key={p.id} p={p} path={f.path} sessionId={sessionId} busy={busy} act={act} alone={is.pieces.length === 1} />)}
        <div className="changed-foot">
          <Button small disabled={busy} title={is.file.kept ? undefined : 'Keep the whole file'} onClick={() => act(is.file.kept ? 'unkeep' : 'keep')}>{is.file.kept ? 'Look at it again' : is.pieces.length > 1 ? 'Keep all' : 'Keep'}</Button>
          <Button small disabled={busy} title={f.kind === 'added' ? 'Take the new file away' : f.kind === 'deleted' ? 'Bring the file back' : 'Take the whole file back'} onClick={() => act('back')}>{f.kind === 'deleted' ? 'Bring back' : is.pieces.length > 1 ? 'Take all back' : 'Take back'}</Button>
          {f.kind !== 'deleted' && !alone && <Button small look="quiet" onClick={() => openFile(sessionId, { path: f.path })}>Open</Button>}
        </div>
      </>}
    </section>
  )
}

/** A new file can have thousands of lines, and drawing them all at once takes long. */
const FIRST = 400, MORE = 2_000
/** `alone`: the only piece of its file. Then what is below the file says it already. */
function Piece({ p, path, sessionId, busy, act, alone }: { p: ChangePiece; path: string; sessionId: string; busy: boolean; alone: boolean; act: (deed: PieceDeed, piece?: string) => void }): ReactNode {
  const [range, setRange] = useState<[number, number] | null>(null), [most, setMost] = useState(FIRST), box = useRef<HTMLDivElement>(null)
  if (p.kept) return <button type="button" className="changed-kept" onClick={() => act('unkeep', p.id)}>{p.lines.filter((l) => l.sign !== ' ').length} lines kept</button>
  let was = p.was, is = p.is
  const rows = p.lines.map((l) => ({ ...l, n: l.sign === '-' ? was : is, _: l.sign !== '+' ? was++ : 0, __: l.sign !== '-' ? is++ : 0 })), within = (i: number): boolean => !!range && i >= range[0] && i <= range[1]
  // Shift takes in the lines between, as in a list.
  const pick = (i: number, more: boolean): void => setRange(more && range ? [Math.min(range[0], i), Math.max(range[1], i)] : range?.[0] === i && range[1] === i ? null : [i, i])
  const keys = (e: KeyboardEvent, i: number): void => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(i, e.shiftKey) } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const to = i + (e.key === 'ArrowDown' ? 1 : -1); if (rows[to] && to < most) { (box.current?.children[to] as HTMLElement | undefined)?.focus(); if (e.shiftKey) setRange((r) => (r ? [Math.min(r[0], to), Math.max(r[1], to)] : [Math.min(i, to), Math.max(i, to)])) } }
  }
  return (
    <div className="changed-piece">
      <div className="diff"><div ref={box}>{rows.slice(0, most).map((l, i) => (
        <div key={i} role="button" tabIndex={i === (range?.[0] ?? 0) ? 0 : -1} aria-pressed={within(i)} title="Say something about this line" className={`${l.sign === '+' ? 'added' : l.sign === '-' ? 'removed' : ''}${within(i) ? ' picked' : ''}`} onClick={(e) => pick(i, e.shiftKey)} onKeyDown={(e) => keys(e, i)}><span>{l.n}</span><i>{l.sign}</i><code>{l.sign === '-' ? l.text || ' ' : <Painted text={l.text || ' '} of={languageOf(path)} />}</code></div>
      ))}</div></div>
      {rows.length > most && <div className="changed-foot"><button type="button" className="link" onClick={() => setMost(most + MORE)}>Show {(Math.min(rows.length - most, MORE)).toLocaleString('en')} more lines</button></div>}
      {range ? <Say key={range.join()} path={path} rows={rows.slice(range[0], range[1] + 1)} sessionId={sessionId} onDone={() => setRange(null)} />
        : !alone && <div className="changed-foot"><Button small disabled={busy} onClick={() => act('keep', p.id)}>Keep</Button><Button small disabled={busy} onClick={() => act('back', p.id)}>Take back</Button></div>}
    </div>
  )
}
/** A word about the picked lines. It goes into the chat like every other message. */
export function Say({ path, rows, sessionId, onDone, calm }: { path: string; rows: { n: number; sign: string; text: string }[]; sessionId: string; onDone: () => void; /** It waits until somebody goes there, because a link brought the lines up. */ calm?: boolean }): ReactNode {
  const [words, setWords] = useState(''), [busy, setBusy] = useState(false), n = rows.map((r) => r.n)
  const send = (): void => { if (!words.trim() || busy) return; setBusy(true); void attempt(async () => { await client.ask('chat.send', { sessionId, text: aboutLines(path, Math.min(...n), Math.max(...n), rows.map((r) => r.text), words) }); onDone() }).finally(() => setBusy(false)) }
  return (
    <form className="changed-say" onSubmit={(e) => { e.preventDefault(); send() }}>
      <input className="field" autoFocus={!calm} aria-label="Say something about these lines" placeholder={rows.length === 1 ? 'What about this line?' : `What about these ${rows.length} lines?`} value={words} maxLength={4_000} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onDone() } }} />
      <Button type="submit" small look="main" disabled={busy || !words.trim()}>Send</Button>
    </form>
  )
}
