import { useEffect, useState, type ReactNode } from 'react'
import { provenWords, type TrySide, type TwoTries } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, openSession, useApp } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import './tries.css'

/** The two tries of this chat, as they are now. */
export function useTries(sessionId: string | null | undefined): TwoTries | null {
  const [got, setGot] = useState<{ id: string; is: TwoTries | null } | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!sessionId || !connected) return
    let on = true
    const ask = (): void => { client.ask('tries.get', { sessionId }).then((is) => { if (on) setGot({ id: sessionId, is }) }, () => {}) }
    ask()
    const off = client.on('tries', (p) => { if (p.sessionId === sessionId) ask() })
    return () => { on = false; off() }
  }, [sessionId, connected])
  return got && got.id === sessionId ? got.is : null
}

/** Before it begins: the task, and who tries it. Without a frame or a heading of its own. `text`: what stands in the message field. */
export function TriesStart({ sessionId, text, onDone, onClose }: { sessionId: string; text: string; onDone: () => void; onClose: () => void }): ReactNode {
  const own = useApp((s) => s.sessions.find((x) => x.id === sessionId)?.modelId ?? ''), [offer, setOffer] = useState<{ problem: string } | { left: number; models: { modelId: string; name: string }[] } | null>(null), [task, setTask] = useState(text), [two, setTwo] = useState<[string, string] | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { let on = true; client.ask('tries.offer', { sessionId }).then((o) => { if (on) setOffer(o) }, () => { if (on) setOffer({ problem: 'The app can\'t look at this project now.' }) }); return () => { on = false } }, [sessionId])
  if (!offer) return null
  if ('problem' in offer) return <p className="soft">{offer.problem}</p>
  const { models, left } = offer, first = models.find((m) => m.modelId === own)?.modelId ?? models[0]?.modelId ?? '', now = two ?? [first, models.find((m) => m.modelId !== first)?.modelId ?? first]
  const start = (): void => { setBusy(true); void attempt(async () => { await client.ask('tries.start', { sessionId, text: task.trim(), models: [now[0]!, now[1]!] }); onDone() }).finally(() => setBusy(false)) }
  const choice = (i: 0 | 1): ReactNode => <label><span>{i ? 'Second' : 'First'}</span><select className="field" value={now[i]} onChange={(e) => setTwo(i ? [now[0]!, e.target.value] : [e.target.value, now[1]!])}>{models.map((m) => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}</select></label>
  return (
    <form className="tries-start" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }} onSubmit={(e) => { e.preventDefault(); if (task.trim() && first && !busy) start() }}>
      <p>Both do the same task, each in a copy of the project. You take the better one.</p>
      <label><span>Task</span><textarea className="field" autoFocus rows={4} value={task} onChange={(e) => setTask(e.target.value)} /></label>
      <div className="tries-two">{choice(0)}{choice(1)}</div>
      {left > 0 && <p>{left === 1 ? 'One changed file is not saved as a commit' : `${left} changed files are not saved as a commit`}, so the copies won't have {left === 1 ? 'it' : 'them'}.</p>}
      <div><Button type="submit" look="main" small disabled={busy || !task.trim() || !first}>Begin</Button></div>
    </form>
  )
}

const STATE: Record<TrySide['state'], string> = { waiting: 'Has not begun', working: 'Works on it', asks: 'Waits for your answer', done: 'Is done', failed: 'Did not work out', stopped: 'Was stopped' }
const time = (s: number): string => (s < 90 ? `${s} seconds` : `${Math.round(s / 60)} minutes`)
/** The two side by side. Nothing when this chat has none. */
export function TriesView({ sessionId }: { sessionId: string }): ReactNode {
  const t = useTries(sessionId), [busy, setBusy] = useState(false), [sure, setSure] = useState<TwoTries | null>(null)
  useEffect(() => setSure(null), [sessionId])
  if (!t) return null
  const act = (work: () => Promise<unknown>): void => { setBusy(true); void attempt(work).finally(() => setBusy(false)) }, runs = t.sides.some((s) => s.state === 'working' || s.state === 'asks'), over = !runs && !t.rests, lost = sure?.sides.filter((s) => s.sessionId !== t.taken && s.files.length > 0) ?? []
  return (
    <div className="tries">
      <div className="tries-two">
        {t.sides.map((s, i) => (
          <section key={s.sessionId} aria-label={`Try ${i + 1}`}>
            <h4>{s.name}</h4>
            <p className={s.state === 'asks' ? 'now' : undefined} aria-live="polite">{t.taken === s.sessionId ? 'You took this one' : STATE[s.state]}{s.seconds && s.state === 'done' ? ` after ${time(s.seconds)}` : ''}.</p>
            {s.files.length > 0 && <p title={s.files.join('\n')}>{s.files.length === 1 ? 'One file is' : `${s.files.length} files are`} different.</p>}
            {s.ran.map((r) => <p key={r.kind} title={r.command}>{provenWords(r)}</p>)}
            {s.says && <p className="tries-says">{s.says}</p>}
            <div className="tries-foot">{!t.taken && over && s.files.length > 0 && !s.gone && <Button small disabled={busy} onClick={() => act(() => client.ask('tries.take', { id: t.id, sessionId: s.sessionId }))}>Take this one</Button>}{s.sessionId !== sessionId && <button type="button" className="link" onClick={() => void openSession(s.sessionId)}>Open its chat</button>}</div>
          </section>
        ))}
      </div>
      {sure ? <div role="alert"><p>Both copies are deleted.{lost.length ? ` What ${lost.length === 1 ? lost[0]!.name : 'both'} did there is lost${lost.length === 1 ? '' : ', and nothing of it is in your project'}.` : ''}</p><div className="tries-foot"><Button small look="danger" disabled={busy} onClick={() => act(async () => { await client.ask('tries.end', { id: sure.id, sure: sure.sides.map((s) => ({ files: s.files.length, commits: s.commits })) }); setSure(null) })}>Delete them</Button><Button small look="quiet" onClick={() => setSure(null)}>Keep them</Button></div></div>
        : <div className="tries-foot">{t.rests && !runs && <Button small disabled={busy} onClick={() => act(() => client.ask('tries.go', { id: t.id }))}>Go on</Button>}{runs && <Button small disabled={busy} onClick={() => act(() => client.ask('tries.stop', { id: t.id }))}>Stop both</Button>}{!runs && <Button small look="quiet" disabled={busy} onClick={() => setSure(t)}>Delete both copies</Button>}</div>}
    </div>
  )
}
