import { useEffect, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import type { Haste, PlanRun, PlanText, RunTask, Session, TaskState } from '@app/shared'
import { client } from '../lib/client.ts'
import { showPlan } from '../lib/side.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'

/** The plan that is carried out in this chat, as it is now. */
function usePlanRun(id: string | null | undefined): PlanRun | null {
  const [run, setRun] = useState<{ id: string; run: PlanRun | null } | null>(null)
  useEffect(() => {
    if (!id) return
    let on = true, heard = false
    const off = client.on('plan.run', (p) => { if (p.sessionId === id) { heard = true; setRun({ id, run: p.run }) } })
    client.ask('plan.run', { sessionId: id }).then((r) => { if (on && !heard) setRun({ id, run: r }) }, () => {})
    return () => { on = false; off() }
  }, [id])
  return run && run.id === id ? run.run : null
}
export const startPlan = (sessionId: string, path: string, mark: string, how: { light?: string | null; haste?: Haste } = {}): Promise<unknown> => attempt(() => client.ask('plan.start', { sessionId, path, mark, ...how }))

const STATE: Record<TaskState, string> = { working: 'Working on it', done: 'Done', look: 'Look whether it is right', unchecked: 'Done, but nothing checked it', failed: 'It did not work out', refused: 'A step was not allowed', skipped: 'Skipped', stopped: 'Stopped in the middle', open: 'It will be done again' }
const HEAD: Record<PlanRun['state'], string> = { working: 'The plan is being carried out.', pausing: 'It pauses after this task.', paused: 'The plan is paused.', waits: 'The plan waits for you.', done: 'The plan is through.' }

/** Above the text of the plan: start, pause, go on, and the tasks that need a word of the user. */
export function RunBar({ id, plan }: { id: string; plan: PlanText }): ReactNode {
  const now = usePlanRun(id), run = now?.path === plan.path ? now : null, elsewhere = now && now.path !== plan.path && (now.state === 'working' || now.state === 'pausing'), [busy, setBusy] = useState(false), [how, setHow] = useState<How>({}), pair = useApp((s) => !!s.sessions.find((x) => x.id === id)?.pair)
  const act = (work: () => Promise<unknown>): void => { setBusy(true); void attempt(async () => { await work() }).finally(() => setBusy(false)) }
  const open = plan.tasks.filter((t) => !t.done).length, ticked = new Set(plan.tasks.filter((t) => t.done).map((t) => t.title))
  if (elsewhere) return <div className="plan-note"><p>Another plan is being carried out in this chat.</p><Button small look="quiet" onClick={() => showPlan(id, now.path, true)}>Show it</Button></div>
  const light = how.light !== undefined ? how.light : run?.light?.modelId ?? null, haste = how.haste ?? run?.haste ?? 'normal'
  const change = (c: How): void => { setHow({ ...how, ...c }); if (run && run.state !== 'done') void attempt(() => client.ask('plan.how', { sessionId: id, ...c })) }
  const ways = <Ways id={id} light={light} haste={haste} change={change} />, two = !!(light || pair), who = two && open > 0 && <Who id={id} plan={plan} />
  const works = run?.state === 'working' || run?.state === 'pausing', start = <Button small disabled={busy} onClick={() => act(() => startPlan(id, plan.path, plan.mark, { light, haste }))}>{run ? 'Start again' : 'Start'}</Button>
  if (!run) return open ? <><div className="plan-note"><p>{open === 1 ? 'One task is open.' : `${open} tasks are open.`}</p>{ways}{start}</div>{who}</> : null
  const shown = run.tasks.filter((t) => t.state !== 'done' && !(ticked.has(t.title) && t.state !== 'working'))
  return (
    <div className="plan-gaps" role="group" aria-label="The run of this plan">
      <div><p role="status"><b>{HEAD[run.state]}</b>{run.why && <span>{run.why}</span>}</p>
        {works ? <><Button small disabled={busy || run.state === 'pausing'} onClick={() => act(() => client.ask('plan.pause', { sessionId: id }))}>Pause</Button><Button small look="quiet" onClick={() => act(() => client.ask('chat.stop', { sessionId: id }))}>Stop now</Button></>
          : run.state === 'paused' ? <Button small disabled={busy} onClick={() => act(() => client.ask('plan.go', { sessionId: id }))}>Go on</Button> : run.state === 'done' && open > 0 && start}
      </div>
      {open > 0 && <div>{ways}</div>}
      {shown.map((t) => <Task key={t.key} id={id} task={t} works={works} busy={busy} act={act} />)}
      {two && <ByWhom tasks={run.tasks} />}
      {who}
    </div>
  )
}

interface How { light?: string | null; haste?: Haste }
const PACE: [Haste, string][] = [['gentle', 'Gentle, with breaks'], ['normal', 'Normal'], ['fast', 'Fast, without breaks']]
/** A second model for the simple tasks, and the pace. */
function Ways({ id, light, haste, change }: { id: string; light: string | null; haste: Haste; change: (c: How) => void }): ReactNode {
  const [all, setAll] = useState<{ modelId: string; name: string; problem?: string }[]>([]), model = useApp((s) => s.sessions.find((x) => x.id === id)?.modelId)
  useEffect(() => { let on = true; client.ask('plan.helpers', { sessionId: id }).then((r) => { if (on) setAll(r) }, () => {}); return () => { on = false } }, [id, model])
  const can = all.filter((m) => !m.problem || m.modelId === light)
  return <>
    {can.length > 0 && <select className="field" aria-label="Second model for simple tasks" title="It takes a task only when it has shown that it can do such work, or when you choose it for the task" value={light ?? ''} onChange={(e) => change({ light: e.target.value || null })}><option value="">One model</option>{can.map((m) => <option key={m.modelId} value={m.modelId}>With {m.name}</option>)}</select>}
    <select className="field" aria-label="Pace" value={haste} onChange={(e) => change({ haste: e.target.value as Haste })}>{PACE.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select>
  </>
}
/** Who shall do the open tasks. It is written into the plan. */
function Who({ id, plan }: { id: string; plan: PlanText }): ReactNode {
  return (
    <details className="plan-who"><summary>Who does what</summary>
      {plan.tasks.filter((t) => !t.done).map((t) => <label key={t.line}><span>{t.title}</span><select className="field" value={t.who ?? 'auto'} onChange={(e) => void attempt(() => client.ask('plan.field', { sessionId: id, path: plan.path, mark: plan.mark, line: t.line, field: 'who', value: e.target.value }))}><option value="auto">The app decides</option><option value="strong">Strong model</option><option value="light">Light model</option></select></label>)}
    </details>
  )
}
function ByWhom({ tasks }: { tasks: RunTask[] }): ReactNode {
  const done = tasks.filter((t) => t.state === 'done' && t.by)
  return done.length ? <details className="plan-who"><summary>Who did what</summary>{done.map((t) => <p key={t.key}><span>{t.title}</span><span>{t.by === 'light' ? 'Light model' : 'Strong model'}{t.second ? ', read again' : ''}</span></p>)}</details> : null
}

function Task({ id, task: t, works, busy, act }: { id: string; task: RunTask; works: boolean; busy: boolean; act: (work: () => Promise<unknown>) => void }): ReactNode {
  const [note, setNote] = useState<string | null>(null), looks = t.state === 'look' || t.state === 'unchecked'
  const doubt = looks ? [t.tests?.length ? `Changed, and they decide what a check tests: ${t.tests.join(', ')}.` : '', t.unsure ? 'The app could not see all files that were changed.' : ''].filter(Boolean).join(' ') : ''
  const steer = (what: 'skip' | 'redo' | 'right', words?: string): void => act(async () => { await client.ask('plan.task', { sessionId: id, key: t.key, do: what, ...(words?.trim() ? { note: words } : {}) }); setNote(null) })
  return (
    <div>
      <p><b>{t.title}</b><span>{t.up && t.state === 'open' ? 'The strong model takes it' : STATE[t.state]}{t.state === 'look' && t.check && !doubt ? `: ${t.check.text}` : ''}{t.tries > 1 ? `. ${t.tries} tries` : ''}</span>{doubt && <span>{doubt}</span>}</p>
      {note !== null ? <form className="plan-again" onSubmit={(e) => { e.preventDefault(); steer('redo', note) }}><input className="field" autoFocus aria-label="What is wrong" placeholder="What is wrong, if you want to say it" value={note} onChange={(e) => setNote(e.target.value)} /><Button small type="submit" disabled={busy}>Do it again</Button><Button small look="quiet" onClick={() => setNote(null)}>Cancel</Button></form>
        : t.state === 'working' ? works && <Button small look="quiet" disabled={busy} onClick={() => steer('skip')}>Skip</Button>
          : <>{looks && <Button small disabled={busy} onClick={() => steer('right')}>It is right</Button>}{t.state !== 'open' && t.state !== 'stopped' && <Button small look="quiet" disabled={busy} onClick={() => setNote('')}>Do it again</Button>}{t.state !== 'skipped' && !looks && <Button small look="quiet" disabled={busy} onClick={() => steer('skip')}>Skip</Button>}</>}
    </div>
  )
}

/** In the chat, when the plan rests and somebody has to say how it goes on. */
export function PlanRests({ session: { id, state } }: { session: Session }): ReactNode {
  const run = usePlanRun(id)
  if (!run || state !== 'idle' || (run.state !== 'paused' && run.state !== 'waits')) return null
  return (
    <motion.section className="ask" aria-label="The plan" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.18 }}>
      <h2>{HEAD[run.state].replace(/\.$/, '')}</h2>
      {run.why && <p>{run.why}</p>}
      <div className="ask-row">{run.state === 'paused' && <Button onClick={() => void attempt(() => client.ask('plan.go', { sessionId: id }))}>Go on</Button>}<Button look={run.state === 'paused' ? 'quiet' : 'plain'} onClick={() => showPlan(id, run.path, true)}>Show the plan</Button></div>
    </motion.section>
  )
}
