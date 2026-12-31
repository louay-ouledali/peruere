import type { AppEvent, Message, MixPiece, PlanRun, PlanTask, Research, RunTask, WorkList, WorkMay, WorkNote, WorkTask } from '@app/shared'
import { keysOf } from '../plan/run.ts'
import type { List } from './list.ts'
import { doing, proves } from './words.ts'

/** One list out of everything that can be going on in a session. Each kind is read from where it is kept anyway, and only its words are put into the same form here. */

type Shown = Omit<WorkList, 'sessionId'>
const clip = (t: string, most = 240): string => { const one = t.replace(/\s+/g, ' ').trim(); return one.length > most ? `${one.slice(0, most - 1).trimEnd()}…` : one }

/** `now`: the answer that is being written, if there is one. */
export function ofModel(l: List, now: Message | null): Shown {
  // An answer that says nothing about the list may be about something else. Then nothing in it is being done.
  const runs = !!now && l.messageId === now.id
  const tasks = l.tasks.map((t: WorkNote): WorkTask => {
    const at = t.state === 'working' && !runs ? 'open' : t.state
    return { id: t.id, title: t.title, state: at, ...(at === 'working' ? { now: doing(now!) } : {}), ...(t.seconds && at !== 'working' ? { seconds: t.seconds } : {}), ...(t.proven ? { proven: true } : {}) }
  })
  return { from: 'model', tasks, runs, ...(runs && l.stops ? { stops: true } : {}), may: ['add', 'words', 'order', 'skip', ...(runs ? ['stop' as const] : ['close' as const])] }
}

/** `seconds`: how long each answer took. */
export function ofPlan(run: PlanRun, file: PlanTask[] | null, now: Message | null, seconds: (messageId: string) => number | undefined): Shown {
  const runs = run.state === 'working' || run.state === 'pausing', keys = file ? keysOf(file) : run.tasks.map((t) => t.key)
  const tasks = keys.map((key, i): WorkTask => {
    const t = file?.[i], e = run.tasks.find((x) => x.key === key), took = e?.messageId ? seconds(e.messageId) : undefined
    // The box in the file counts more than what the app remembers.
    const state = t?.done || (!t?.box && e?.state === 'done') ? 'done' : planState(e, runs)
    const why = state === 'done' ? (e?.state === 'unchecked' && !t?.done ? 'Nothing has checked it.' : '') : whyOf(e)
    return {
      id: key, title: t?.title ?? e!.title, state, ...(state === 'working' ? { now: now ? doing(now) || 'Begins' : 'Begins' } : took ? { seconds: Math.round(took) } : {}),
      ...(e && e.tries > 1 ? { tries: e.tries } : {}), ...(e?.by && (run.light || run.tasks.some((x) => x.by === 'light')) ? { by: e.by } : {}), ...(why ? { why } : {}), ...(state === 'done' && e?.state === 'done' && e.check?.kind === 'command' ? { proven: true } : {}),
    }
  })
  const boxes = !!file?.length && file.every((t) => t.box), still = !!file?.length && file.every((t) => !t.after.length)
  // A plan that rests begins again when something in it is skipped, so that is only possible while it works or is paused.
  const may: WorkMay[] = [...(boxes ? ['add' as const, 'words' as const] : []), ...(boxes && still ? ['order' as const] : []), ...(runs || run.state === 'paused' ? ['skip' as const] : []), ...(runs ? ['stop' as const] : [])]
  return { from: 'plan', tasks, runs, ...(run.state === 'pausing' ? { stops: true } : {}), may }
}
function planState(e: RunTask | undefined, runs: boolean): WorkTask['state'] {
  const state = e?.state
  switch (state) {
    case undefined: case 'open': case 'done': return 'open'
    case 'working': return runs ? 'working' : 'stopped'
    case 'unchecked': return 'done'
    case 'refused': return 'failed'
    default: return state
  }
}
function whyOf(e: RunTask | undefined): string {
  switch (e?.state) {
    case 'look': return e.check ? `Look whether it is right: ${clip(e.check.text)}` : 'Look whether it is right.'
    case 'refused': return 'A step of it was not allowed.'
    case 'failed': return e.check?.kind === 'command' ? `The check did not pass: ${clip(e.check.text, 120)}` : 'It did not work out.'
    case 'stopped': return 'It was cut off in the middle.'
    case 'open': return e.up ? 'The strong model takes it later.' : e.note ? 'It will be done again.' : ''
    default: return ''
  }
}

export function ofPair(pieces: MixPiece[], m: Message): Shown {
  const runs = m.state === 'streaming', state: Record<MixPiece['state'], WorkTask['state']> = { waiting: 'open', working: 'working', done: 'done', failed: 'failed', refused: 'failed', stopped: 'stopped' }
  const tasks = pieces.map((p): WorkTask => ({
    id: p.id, title: p.title, state: state[p.state], by: p.by, ...(p.tries > 1 ? { tries: p.tries } : {}),
    ...(p.state === 'working' ? { now: doing({ state: m.state, steps: m.steps?.filter((s) => s.piece === p.id) }) } : {}),
    ...(p.state === 'refused' ? { why: 'A step of it was not allowed.' } : p.state === 'failed' ? { why: p.report ? clip(p.report) : 'It did not work out.' } : {}),
    ...(p.state === 'done' && p.checked?.ok && !p.unchecked && proves(p.checked.command) ? { proven: true } : {}),
  }))
  return { from: 'pair', tasks, runs, may: [] }
}

export function ofResearch(r: Research): Shown {
  const runs = r.state === 'working' || r.state === 'needs-you', waits = r.state === 'needs-you' ? 'Waits for your answer' : null
  /** The step that is being worked on, in the words of a list. A step of a research that is through was done by the app itself, so no "not checked" stands by it. */
  const here = (is: boolean, over: boolean): Pick<WorkTask, 'state' | 'now' | 'proven'> => (over ? { state: 'done', proven: true } : !is ? { state: 'open' } : runs ? { state: 'working', now: waits ?? r.doing ?? 'Works on it' } : { state: r.state === 'failed' ? 'failed' : 'stopped' })
  const order = ['task', 'plan', 'read', 'outline', 'write', 'check'], at = order.indexOf(r.phase), all = r.state === 'done', told = r.questions.some((q) => q.state === 'working')
  const written = r.sections?.filter((s) => s.done).length ?? 0
  const tasks: WorkTask[] = [
    { id: 'plan', title: 'Plan what to look into', ...here(at <= 1, all || at > 1) },
    ...r.questions.map((q, i): WorkTask => {
      const over = q.state === 'done' || q.state === 'thin'
      return { id: `q ${q.id}`, title: q.text, ...here(at === 2 && (q.state === 'working' || (!told && i === r.questions.findIndex((x) => x.state === 'waiting'))), over), ...(q.state === 'thin' ? { why: 'Little was found about it.' } : {}) }
    }),
    { id: 'write', title: 'Write the report', ...here(at === 3 || at === 4, all || at > 4) }, { id: 'check', title: 'Look up every quote again', ...here(at === 5, all) },
  ]
  if (at === 4 && runs && r.sections?.length) { const w = tasks.find((t) => t.id === 'write')!; w.now = `Writes part ${Math.min(r.sections.length, written + 1)} of ${r.sections.length}` }
  return { from: 'research', tasks, runs, may: [] }
}

/** Which of them is shown: the one something happened with last. What is through goes away when the user writes the next message. */
export function newest(events: AppEvent[]): { kind: 'model' | 'plan' } | { kind: 'pair' | 'research'; messageId: string } | null {
  for (const e of events.toReversed()) {
    if (e.type === 'work.changed') { if (!e.gone && e.tasks.length) return { kind: 'model' }; continue }
    if (e.type === 'plan.run' || e.type === 'plan.task') return { kind: 'plan' }
    if (e.type === 'piece.changed') return { kind: 'pair', messageId: e.messageId }
    if (e.type === 'research.changed') return { kind: 'research', messageId: e.messageId }
  }
  return null
}
