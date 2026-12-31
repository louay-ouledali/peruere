import { useEffect, useState, type ReactNode } from 'react'
import { UNTIL_LIMITS, UNTIL_USUAL, untilWords, type ProjectCheck, type Until, type UntilState } from '@app/shared'
import { client } from '../lib/client.ts'
import { Button, Switch } from '../ui/basics.tsx'
import './until.css'

const NAMES: Record<ProjectCheck['kind'], string> = { tests: 'The tests pass', types: 'The types are right', build: 'It builds', style: 'The style is right' }
const whole = (text: string, most: number, usual: number): number => { const n = Math.round(Number(text)); return Number.isFinite(n) && n >= 1 ? Math.min(most, n) : usual }

/** What right means for the next message: a check of the project, or a command of the user. Without a frame of its own. `value`: what is set now. */
export function UntilChoice({ sessionId, value, onDone, onClose }: { sessionId: string; value: Until | null; onDone: (until: Until | null) => void; onClose: () => void }): ReactNode {
  const [checks, setChecks] = useState<ProjectCheck[] | null>(null), [check, setCheck] = useState(value?.check ?? ''), [asked, setAsked] = useState(value ? !!value.asked : false), [rounds, setRounds] = useState(String(value?.rounds ?? UNTIL_USUAL.rounds)), [minutes, setMinutes] = useState(String(value?.minutes ?? UNTIL_USUAL.minutes))
  useEffect(() => { let here = true; void client.ask('project.checks', { sessionId }).then((c) => { if (here) { setChecks(c); if (!value) setCheck((now) => now || c[0]?.command || '') } }, () => { if (here) setChecks([]) }); return () => { here = false } }, [sessionId])
  return (
    <form className="until" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }} onSubmit={(e) => { e.preventDefault(); if (check.trim() || asked) onDone({ ...(check.trim() ? { check: check.trim() } : {}), ...(asked ? { asked: true as const } : {}), rounds: whole(rounds, UNTIL_LIMITS.rounds, UNTIL_USUAL.rounds), minutes: whole(minutes, UNTIL_LIMITS.minutes, UNTIL_USUAL.minutes) }) }}>
      <p>It goes on until this is so.</p>
      <label className="until-asked"><span>Nothing I asked for is missing</span><Switch label="Nothing I asked for is missing" on={asked} onChange={setAsked} /></label>
      {!!checks?.length && <div className="until-checks" role="radiogroup" aria-label="What has to pass">{checks.map((c) => <button key={c.command} type="button" role="radio" aria-checked={check === c.command} onClick={() => setCheck(c.command)}><b>{NAMES[c.kind]}</b><code>{c.command}</code></button>)}</div>}
      <label><span>A command that has to pass</span><input className="field" autoFocus spellCheck={false} maxLength={UNTIL_LIMITS.check} placeholder="npm test" value={check} onChange={(e) => setCheck(e.target.value)} /></label>
      <div className="until-limits">
        <label><span>Checks at most</span><input className="field" inputMode="numeric" value={rounds} onChange={(e) => setRounds(e.target.value)} /></label>
        <label><span>Minutes at most</span><input className="field" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
      </div>
      <div className="until-foot"><Button type="submit" look="main" small disabled={!check.trim() && !asked}>Use it</Button>{value && <button type="button" className="link" onClick={() => onDone(null)}>Not any more</button>}</div>
    </form>
  )
}
/** One quiet line under an answer: whether the check of the user passed. `until` comes from the message. */
export function UntilLine({ until }: { until: UntilState }): ReactNode {
  return <p className={`until-line${until.end && until.end !== 'right' ? ' open' : ''}`} title={until.check} aria-live="polite">{untilWords(until)}</p>
}
