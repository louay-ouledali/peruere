import { useState, type KeyboardEvent, type ReactNode } from 'react'
import type { WorkMay, WorkTask } from '@app/shared'
import { Button } from '../ui/basics.tsx'
import { Icon, IconButton } from '../ui/Icons.tsx'
import { Ring } from '../ui/Ring.tsx'
import { changeWork, took, useWork } from './state.ts'
import './work.css'

/** So many done ones are shown. The older ones wait behind one line, so what comes next stays in view. */
const FEW = 3
const SAID: Record<WorkTask['state'], string> = { open: 'To do', working: 'Being done', done: 'Done', look: 'Waits for you', failed: 'Did not work out', skipped: 'Skipped', stopped: 'Stopped' }

/** All tasks of a chat in their order: what is done, what happens now, and what comes. Without a frame or a heading of its own. */
export function WorkList({ sessionId }: { sessionId: string }): ReactNode {
  const work = useWork(sessionId), [all, setAll] = useState(false), [open, setOpen] = useState<string | null>(null), [adding, setAdding] = useState(false)
  if (!work) return null
  const { tasks, list } = work, may = (x: WorkMay): boolean => list.may.includes(x)
  // Only those at the very top are folded. One that was done between open ones stays in its place.
  const first = tasks.findIndex((t) => t.state !== 'done'), before = first < 0 ? tasks.length : first, hidden = all || before <= FEW + 1 ? 0 : before - FEW
  const add = (title: string): void => { setAdding(false); if (title.trim()) void changeWork(sessionId, { do: 'add', title }) }
  return (
    <div className="work">
      {hidden > 0 && <button type="button" className="work-more" onClick={() => setAll(true)}>{hidden} more done</button>}
      <ol>{tasks.map((t, i) => (i < hidden ? null : <Task key={t.id} t={t} n={i + 1} last={i === tasks.length - 1} top={i === 0 || tasks[i - 1]!.state === 'done' || tasks[i - 1]!.state === 'working'} plan={list.from === 'plan'} sessionId={sessionId} may={may} open={open === t.id} onOpen={(on) => setOpen(on ? t.id : null)} />))}</ol>
      {adding && <Words label="A new task" value="" onDone={add} onLeave={() => setAdding(false)} />}
      <div className="work-foot">
        {may('add') && !adding && <button type="button" className="link" onClick={() => setAdding(true)}>Add a task</button>}
        {may('stop') && <button type="button" className="link" aria-pressed={!!list.stops} onClick={() => void changeWork(sessionId, { do: 'stop', on: !list.stops })}>{list.stops ? 'It stops after this one. Go on instead' : 'Stop after this one'}</button>}
        {may('close') && !adding && <button type="button" className="link" onClick={() => void changeWork(sessionId, { do: 'close' })}>Put the list away</button>}
      </div>
    </div>
  )
}

function Task({ t, n, last, top, plan, sessionId, may, open, onOpen }: { t: WorkTask; n: number; last: boolean; /** Nothing it could go before: those above are done or being done. */ top: boolean; plan: boolean; sessionId: string; may: (x: WorkMay) => boolean; open: boolean; onOpen: (on: boolean) => void }): ReactNode {
  const [writes, setWrites] = useState(false), rests = t.state === 'open', words = may('words') && (rests || (t.state === 'working' && !plan)), moves = may('order') && rests, skips = may('skip') && (rests || t.state === 'working' || t.state === 'stopped'), back = !plan && may('skip') && t.state === 'skipped'
  const can = words || moves || skips || back, move = (to: number): void => { if (moves && (to < n ? !top : !last)) void changeWork(sessionId, { do: 'move', id: t.id, to }) }
  const keys = (e: KeyboardEvent): void => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(e.key === 'ArrowUp' ? n - 1 : n + 1) } else if (e.key === 'Escape' && open) { e.stopPropagation(); onOpen(false) }
  }
  const side = t.state === 'done' ? [t.seconds ? took(t.seconds) : '', t.proven ? '' : 'not checked'].filter(Boolean).join(', ') : t.state === 'open' ? '' : t.state === 'working' ? (t.tries && t.tries > 1 ? `try ${t.tries}` : '') : SAID[t.state]
  const inner = (
    <>
      <i>{t.state === 'working' ? <Ring size={16} label={SAID.working} /> : t.state === 'done' ? <><Icon name="done" /><span className="unseen">{SAID.done}</span></> : n}</i>
      <span><b>{t.title}</b>{t.now && <small aria-live="polite">{t.now}</small>}{t.why && t.state !== 'done' && <small>{t.why}</small>}</span>
      {side && <em>{side}</em>}
    </>
  )
  return (
    <li className={`work-task ${t.state}`} onKeyDown={keys}>
      {writes ? <Words label="Other words for this task" value={t.title} onLeave={() => setWrites(false)} onDone={(title) => { setWrites(false); onOpen(false); if (title.trim() && title.trim() !== t.title) void changeWork(sessionId, { do: 'words', id: t.id, title }) }} />
        : can ? <button type="button" className="work-row" aria-expanded={open} onClick={() => onOpen(!open)}>{inner}</button> : <div className="work-row">{inner}</div>}
      {open && can && !writes && (
        <div className="work-can">
          {words && <Button small look="quiet" onClick={() => setWrites(true)}>Change the words</Button>}
          {moves && !top && <IconButton icon="up" look="small" tip="Earlier" title="Alt and the arrow up" onClick={() => move(n - 1)} />}
          {moves && !last && <IconButton icon="down" look="small" tip="Later" title="Alt and the arrow down" onClick={() => move(n + 1)} />}
          {skips && <Button small look="quiet" onClick={() => { onOpen(false); void changeWork(sessionId, { do: 'skip', id: t.id }) }}>Skip it</Button>}
          {back && <Button small look="quiet" onClick={() => { onOpen(false); void changeWork(sessionId, { do: 'back', id: t.id }) }}>Do it after all</Button>}
        </div>
      )}
    </li>
  )
}
/** Enter keeps it, Escape leaves it as it was. */
function Words({ label, value, onDone, onLeave }: { label: string; value: string; onDone: (text: string) => void; onLeave: () => void }): ReactNode {
  const [text, setText] = useState(value)
  return (
    <form className="work-words" onSubmit={(e) => { e.preventDefault(); onDone(text) }}>
      <input className="field" autoFocus aria-label={label} placeholder={label} maxLength={160} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onLeave() } }} onBlur={() => { if (text.trim() === value.trim()) onLeave() }} />
    </form>
  )
}

/** One line with the task that is being done, for where the whole list has no room. Not there when all is done. */
export function WorkLine({ sessionId, onOpen }: { sessionId: string; onOpen: () => void }): ReactNode {
  const work = useWork(sessionId)
  if (!work || work.state === 'done') return null
  const t = work.tasks.find((x) => x.state === 'working') ?? work.tasks.find((x) => x.state === 'open' || x.state === 'stopped') ?? work.tasks.find((x) => x.state === 'look' || x.state === 'failed')
  return t ? <button type="button" className="work-line" title={t.now ?? t.title} onClick={onOpen}><Ring part={work.part} state={work.state} size={20} /><b>{t.title}</b><span>{work.done} of {work.of}</span></button> : null
}
