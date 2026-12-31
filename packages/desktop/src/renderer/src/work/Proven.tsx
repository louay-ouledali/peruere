import { useEffect, useState, type ReactNode } from 'react'
import { provenWords, type Proven } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import './changes.css'

/** What the checks of the project have shown since the last change. null: not known, or this chat changed nothing. */
export function useProven(sessionId: string | null): Proven | null {
  const [got, setGot] = useState<{ id: string; is: Proven } | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected || !sessionId) return
    let on = true
    const ask = (): void => { client.ask('project.proven', { sessionId }).then((is) => { if (on) setGot({ id: sessionId, is }) }, () => { if (on) setGot(null) }) }
    ask()
    const off = client.on('project.changed', (p) => { if (p.sessionId === sessionId) ask() })
    return () => { on = false; off() }
  }, [sessionId, connected])
  return got && got.id === sessionId && got.is.changed ? got.is : null
}
/** The same in a few quiet lines. Nothing when this chat changed nothing. A click lets the AI run what nobody ran yet. */
export const ProvenLines = ({ sessionId }: { sessionId: string }): ReactNode => { const is = useProven(sessionId); return is && <ProvenOf sessionId={sessionId} is={is} /> }
const RUNS: Record<Proven['open'][number]['kind'], string> = { tests: 'Run the tests', types: 'Check the types', build: 'Build it', style: 'Check the style' }
/** Lets the AI run what nobody ran since the last change. */
export function RunOpen({ sessionId, open }: { sessionId: string; open: Proven['open'] }): ReactNode {
  const [busy, setBusy] = useState(false)
  const check = (): void => { setBusy(true); void attempt(() => client.ask('chat.send', { sessionId, text: `Check your work now with ${open.map((c) => `\`${c.command}\``).join(', then ')}. Repair what fails, and don't change a check only to make it pass.` })).finally(() => setBusy(false)) }
  return open.length > 0 && <Button small look="quiet" disabled={busy} title={open.map((c) => c.command).join(', ')} onClick={check}>{open.length === 1 ? RUNS[open[0]!.kind] : 'Run all checks'}</Button>
}
/** `told`: a command of which another line says already how it went. `below`: the button for the rest stands somewhere else. */
export function ProvenOf({ sessionId, is, told, below }: { sessionId: string; is: Proven; told?: string; below?: boolean }): ReactNode {
  const ran = is.ran.filter((r) => r.command !== told), open = is.open.filter((c) => c.command !== told)
  if (!ran.length && !open.length && (told || is.ran.length)) return null
  return (
    <div className="proven" aria-live="polite">
      {ran.map((r) => <p key={r.kind} title={r.command} className={r.state === 'failed' ? 'open' : undefined}>{provenWords(r)}</p>)}
      {open.length > 0 && !is.ran.length && !told && <p>Nothing has checked this yet.</p>}
      {!below && <RunOpen sessionId={sessionId} open={open} />}
    </div>
  )
}
