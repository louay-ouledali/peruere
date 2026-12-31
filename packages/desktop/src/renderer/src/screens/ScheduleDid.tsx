import { useEffect, useState, type ReactNode } from 'react'
import { dollars, SCHEDULE_LIMITS, type Schedule, type ScheduleLog, type ScheduleRun } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp, ways } from '../lib/store.ts'
import { momentText } from '../lib/times.ts'
import { Button } from '../ui/basics.tsx'

const first = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)

/** The last seven days in one line. */
function weekWords({ runs, minutes, cost }: ScheduleLog['week']): string {
  if (!runs) return 'No run in the last 7 days.'
  const took = Math.max(1, Math.round(minutes)), list = [`${runs} ${runs === 1 ? 'run' : 'runs'}`, minutes && `${took} ${took === 1 ? 'minute' : 'minutes'} on this computer`, cost && dollars(cost)].filter(Boolean).join(', ')
  return `In the last 7 days: ${list}.`
}
/** What it said: what it told the user, or else how the run went. */
const saidWords = (r: ScheduleRun, states: Record<ScheduleRun['state'], string>): string => (r.told?.length ? r.told.join(' ') : `${states[r.state]}${r.why ? `. ${r.why}` : ''}`)

/** The runs of one, newest first. A click on a line opens the chat of that run. */
export function Runs({ s, states }: { s: Schedule; states: Record<ScheduleRun['state'], string> }): ReactNode {
  const sessions = useApp((x) => x.sessions), [log, setLog] = useState<ScheduleLog | null>(null), [older, setOlder] = useState<ScheduleRun[]>([]), [more, setMore] = useState<boolean | null>(null)
  // Asked anew when a run begins or ends.
  const newest = s.runs[0], stamp = `${s.id} ${newest?.at} ${newest?.state}`
  useEffect(() => { let on = true; void attempt(async () => { const got = await client.ask('schedules.log', { id: s.id }); if (on) { setLog(got); setOlder([]); setMore(null) } }); return () => { on = false } }, [stamp])
  if (!log) return null
  const runs = [...log.runs, ...older], further = (): void => void attempt(async () => { const got = await client.ask('schedules.log', { id: s.id, before: runs.at(-1)!.at }); setOlder((all) => [...all, ...got.runs]); setMore(got.more) })
  return (
    <>
      <h2 className="part">What it did</h2>
      <p className="soft">{runs.length ? weekWords(log.week) : 'It has not run yet.'}</p>
      {runs.map((r) => {
        const there = !!r.sessionId && sessions.some((x) => x.id === r.sessionId)
        const line = <><span>{first(momentText(new Date(r.at), new Date()))}{r.by?.length ? `, ${r.by.join(', ')}` : ''}</span><span className={r.state === 'failed' || r.state === 'needs-you' ? 'failed' : ''}>{saidWords(r, states)}</span></>
        return there ? <button key={r.at + (r.planned ?? '')} type="button" className="did" onClick={() => void attempt(() => ways.open(r.sessionId!))}>{line}</button> : <div key={r.at + (r.planned ?? '')} className="did">{line}</div>
      })}
      {(more ?? log.more) && <p><button type="button" className="link alone" onClick={further}>Show older ones</button></p>}
    </>
  )
}

/** What it keeps from one run for the next. The user may read it, change it or empty it. */
export function Sheet({ s }: { s: Schedule }): ReactNode {
  const kept = s.sheet ?? '', [text, setText] = useState(kept), [busy, setBusy] = useState(false)
  // A run may write it anew meanwhile.
  useEffect(() => { setText(kept) }, [kept])
  const save = (): void => { setBusy(true); void attempt(async () => { const now = await client.ask('schedules.sheet', { id: s.id, text }); useApp.setState((x) => ({ schedules: x.schedules.map((o) => (o.id === now.id ? now : o)) })) }).finally(() => setBusy(false)) }
  return (
    <>
      <h2 className="part">Its sheet</h2>
      <p className="soft">What it keeps from one run for the next. You can change it.</p>
      <textarea className="field did-sheet" aria-label="Its sheet" maxLength={SCHEDULE_LIMITS.sheet} placeholder="Empty" value={text} onChange={(e) => setText(e.target.value)} />
      {text !== kept && <div className="ask-row"><Button small look="main" disabled={busy} onClick={save}>Save</Button><Button small look="quiet" disabled={busy} onClick={() => setText(kept)}>Leave it as it was</Button></div>}
    </>
  )
}
