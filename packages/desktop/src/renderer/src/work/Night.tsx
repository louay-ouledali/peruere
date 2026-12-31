import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { NIGHT_LIMITS, type Night, type NightJob } from '@app/shared'
import { atDesk } from '../lib/side.ts'
import { client } from '../lib/client.ts'
import { attempt, openSession, useApp } from '../lib/store.ts'
import { Button, Switch } from '../ui/basics.tsx'
import { IconButton } from '../ui/Icons.tsx'
import { Ring } from '../ui/Ring.tsx'
import { ProvenLines } from './Proven.tsx'
import { TimeField } from '../ui/TimeField.tsx'
import './night.css'

export function useNight(): Night | null {
  const [is, setIs] = useState<Night | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected) return
    let on = true
    client.ask('night.get').then((n) => { if (on) setIs(n) }, () => {})
    const off = client.on('night', (n) => setIs(n))
    return () => { on = false; off() }
  }, [connected])
  return is
}
const STATE: Record<NightJob['state'], string> = { waits: '', works: 'works on it', 'needs-you': 'waits for your yes', done: 'done', failed: 'did not work', stopped: 'was stopped' }
const clock = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
/** The next time the clock shows this. */
const next = (time: string): string => { const [h = 0, m = 0] = time.split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); return d.toISOString() }

/** The jobs for the night in the evening, and in the morning what came of them. Without a frame or a heading of its own. */
export function NightView(): ReactNode {
  const n = useNight(), desk = atDesk(), [until, setUntil] = useState('07:00'), [ends, setEnds] = useState(false), [quiet, setQuiet] = useState(true)
  if (!n) return null
  const waits = n.jobs.filter((j) => j.state === 'waits'), begun = n.jobs.filter((j) => j.state !== 'waits'), asks = begun.filter((j) => j.state === 'needs-you').length, done = begun.filter((j) => j.state === 'done').length
  const start = (): void => void attempt(() => client.ask('night.start', { quiet, ...(ends ? { until: next(until) } : {}) }))
  return (
    <div className="night">
      {begun.length > 0 && <>
        <p className="night-sum" role="status">{done} of {n.jobs.length} done{asks ? `. ${asks === 1 ? 'One waits' : `${asks} wait`} for your yes` : ''}{n.on && n.until ? `. The last one begins before ${clock(n.until)}` : ''}.</p>
        {begun.map((j) => <Begun key={j.id} j={j} desk={desk} />)}
      </>}
      {waits.map((j, i) => <Waiting key={j.id} j={j} at={n.jobs.indexOf(j)} first={!i} last={i === waits.length - 1} all={n.jobs} desk={desk} />)}
      {desk && <Add />}
      {n.on ? <div className="night-foot"><Button small onClick={() => void attempt(() => client.ask('night.stop', {}))}>Begin no more</Button>{begun.some((j) => j.state === 'works') && <button type="button" className="link" onClick={() => void attempt(() => client.ask('night.stop', { now: true }))}>Stop at once</button>}</div>
        : desk && waits.length > 0 && <>
          <label className="night-set"><span>Keep the fan quiet<small>Takes breaks while the graphics card is warm</small></span><Switch on={quiet} onChange={setQuiet} label="Keep the fan quiet" /></label>
          <div className="night-set"><span>Begin nothing after a time</span>{ends && <TimeField label="Begin nothing after" value={until} onChange={setUntil} />}<Switch on={ends} onChange={setEnds} label="Begin nothing after a time" /></div>
          <p className="soft">The computer stays awake while it works. What needs your yes waits for you, and the next job begins.</p>
          <div className="night-foot"><Button look="main" onClick={start}>Begin</Button></div>
        </>}
    </div>
  )
}

function Begun({ j, desk }: { j: NightJob; desk: boolean }): ReactNode {
  const there = useApp((s) => s.sessions.some((x) => x.id === j.sessionId)), busy = j.state === 'works' || j.state === 'needs-you'
  return (
    <section className="night-job">
      <header><b>{j.text}</b><em className={j.state === 'needs-you' ? 'asks' : undefined}>{j.state === 'works' && <Ring size={13} />}{STATE[j.state]}</em></header>
      {j.why && <p>{j.why}</p>}
      {j.says && <p className="night-says">{j.says}</p>}
      {there && j.folder && !busy && <ProvenLines sessionId={j.sessionId!} />}
      <div className="night-foot">{there && <Button small onClick={() => void attempt(() => openSession(j.sessionId!))}>{j.state === 'needs-you' ? 'Decide in its chat' : 'Open its chat'}</Button>}{desk && !busy && <Button small look="quiet" onClick={() => void attempt(() => client.ask('night.remove', { id: j.id }))}>Off the list</Button>}</div>
    </section>
  )
}
function Waiting({ j, at, first, last, all, desk }: { j: NightJob; at: number; first: boolean; last: boolean; all: NightJob[]; desk: boolean }): ReactNode {
  const [text, setText] = useState<string | null>(null), row = <><b>{j.text}</b>{(j.folder || j.why) && <small>{j.why ?? j.folder!.split(/[\\/]/).at(-1)}</small>}</>
  // Past the next one that waits, whatever has begun between them.
  const move = (by: 1 | -1): void => { let to = at + by; while (all[to] && all[to]!.state !== 'waits') to += by; if (all[to]) void attempt(() => client.ask('night.change', { id: j.id, to })) }
  const keep = (): void => { const t = text?.trim(); if (!t) return; void attempt(async () => { if (t !== j.text) await client.ask('night.change', { id: j.id, text: t }); setText(null) }) }
  const keys = (e: KeyboardEvent): void => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(e.key === 'ArrowUp' ? -1 : 1) } }
  if (text === null) return desk ? <button type="button" className="night-row" title="Change it. Alt and an arrow key move it" onClick={() => setText(j.text)} onKeyDown={keys}>{row}</button> : <div className="night-row">{row}</div>
  return (
    <form className="night-edit" onSubmit={(e) => { e.preventDefault(); keep() }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setText(null) } }}>
      <textarea className="field" autoFocus aria-label="The job" maxLength={NIGHT_LIMITS.text} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="night-foot"><Button type="submit" small look="main" disabled={!text.trim()}>Keep it</Button><Button small look="quiet" onClick={() => setText(null)}>Cancel</Button>{!first && <IconButton icon="up" look="small" tip="Earlier" onClick={() => move(-1)} />}{!last && <IconButton icon="down" look="small" tip="Later" onClick={() => move(1)} />}<Button small look="quiet" onClick={() => void attempt(() => client.ask('night.remove', { id: j.id }))}>Off the list</Button></div>
    </form>
  )
}
/** One more job. With a folder it may work on the files there, without one it only answers. */
function Add(): ReactNode {
  const [text, setText] = useState(''), [folder, setFolder] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const add = (): void => { if (!text.trim() || busy) return; setBusy(true); void attempt(async () => { await client.ask('night.add', { text: text.trim(), kind: folder ? 'work' : 'chat', ...(folder ? { folder } : {}) }); setText('') }).finally(() => setBusy(false)) }
  return (
    <form className="night-edit" onSubmit={(e) => { e.preventDefault(); add() }}>
      <textarea className="field" aria-label="A job for the night" placeholder="What should be done?" rows={2} maxLength={NIGHT_LIMITS.text} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add() } }} />
      <div className="night-foot"><Button type="submit" small look="main" disabled={busy || !text.trim()}>Put it on the list</Button><Button small look="quiet" title={folder ?? undefined} onClick={() => void attempt(async () => { const f = await window.bridge.pick('folder'); if (f) setFolder(f) })}>{folder ? `In ${folder.split(/[\\/]/).at(-1)}` : 'In a folder'}</Button>{folder && <Button small look="quiet" onClick={() => setFolder(null)}>Without a folder</Button>}</div>
    </form>
  )
}
