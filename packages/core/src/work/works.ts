import type { AppEvent, EventBody, Message, PlanRun, PlanText, WorkChange, WorkList } from '@app/shared'
import { keysOf } from '../plan/run.ts'
import { answerIn } from './desk.ts'
import { changed, listOf } from './list.ts'
import { newest, ofModel, ofPair, ofPlan, ofResearch } from './shown.ts'

/** What the lists need to know of the plan of a session, and what they may do with it. */
interface PlanSide {
  get: (sessionId: string) => PlanRun | null
  /** null when the file is gone. */
  read: (sessionId: string, path: string) => PlanText | null
  /** Each of these changes the file, and nothing in it but this. `n` is the place of a task, from 1. */
  add: (sessionId: string, plan: PlanText, title: string) => void
  words: (sessionId: string, plan: PlanText, n: number, title: string) => void
  move: (sessionId: string, plan: PlanText, n: number, to: number) => void
  skip: (sessionId: string, key: string) => void
  /** Rests after the task that runs, or goes on after all. */
  rest: (sessionId: string, on: boolean) => void
}
interface WorksOptions {
  has: (sessionId: string) => boolean
  /** Those that still count, with answers that were given again left out. */
  events: (sessionId: string) => AppEvent[]
  write: (sessionId: string, e: EventBody) => void
  plan: PlanSide
  push: (d: { sessionId: string; list: WorkList | null }) => void
  now?: () => Date
}
/** Calls come in quick rows, and nobody reads faster than this. */
const QUIET_MS = 200
/** After these a list can look different. */
const NEWS: ReadonlySet<AppEvent['type']> = new Set(['work.changed', 'plan.run', 'plan.task', 'piece.changed', 'research.changed', 'message.user', 'answer.started', 'answer.step', 'answer.done', 'answer.failed', 'answer.stopped', 'tool.asked', 'tool.answered', 'tool.done', 'session.rewound', 'session.returned'])
/** These begin a list. Before one of them there is nothing to look for. */
const FIRST: ReadonlySet<AppEvent['type']> = new Set(['work.changed', 'plan.run', 'piece.changed', 'research.changed', 'session.returned'])

/** The tasks of each session in their order, wherever they come from. */
export class Works {
  #o: WorksOptions
  /** Sessions with a list, and what was told about it last. */
  #known = new Map<string, string>()
  #due = new Map<string, ReturnType<typeof setTimeout>>()
  #closed = false
  constructor(o: WorksOptions) { this.#o = o }

  get(sessionId: string): WorkList | null {
    const list = this.#list(sessionId)
    if (list) this.#known.set(sessionId, JSON.stringify(list))
    return list
  }
  change(sessionId: string, c: WorkChange): WorkList | null {
    const list = this.#list(sessionId), need = { add: 'add', words: 'words', move: 'order', skip: 'skip', back: 'skip', stop: 'stop', close: 'close' } as const
    if (!list) throw new Error('There is no list of tasks here any more.')
    if (!list.may.includes(need[c.do])) throw new Error('This can\'t be changed in this list right now.')
    if (list.from === 'plan') this.#inPlan(sessionId, c)
    else {
      const old = listOf(this.#o.events(sessionId))!
      const next = c.do === 'close' || c.do === 'stop' ? old.tasks : changed(old.tasks, c, this.#o.now?.() ?? new Date()), stops = c.do === 'stop' ? c.on : old.stops && !!list.stops
      this.#o.write(sessionId, { type: 'work.changed', messageId: old.messageId, tasks: next, by: 'user', ...(stops ? { stops: true } : {}), ...(c.do === 'close' ? { gone: true } : {}) })
    }
    this.#tell(sessionId)
    return this.#list(sessionId)
  }
  #inPlan(sessionId: string, c: WorkChange): void {
    const { plan } = this.#o, run = plan.get(sessionId)!
    if (c.do === 'stop') return plan.rest(sessionId, c.on)
    if (c.do === 'skip') return plan.skip(sessionId, c.id)
    if (c.do === 'back' || c.do === 'close') throw new Error('This can\'t be changed in a plan.')
    const file = plan.read(sessionId, run.path)
    if (!file) throw new Error('The file of this plan is no longer there.')
    if (c.do === 'add') return plan.add(sessionId, file, c.title)
    const at = keysOf(file.tasks).indexOf(c.id), t = file.tasks[at], e = run.tasks.find((x) => x.key === c.id)
    if (!t) throw new Error('This task is no longer in the plan.')
    if (t.done || e?.state === 'done') throw new Error('This one is done already.')
    // What the app remembers of a task goes by its title.
    if (e && e.state !== 'open') throw new Error('This task has begun already. Change it in the plan itself.')
    if (c.do === 'words') return plan.words(sessionId, file, t.n, c.title)
    const first = file.tasks.findLastIndex((x, i) => i !== at && (x.done || run.tasks.some((r) => r.key === keysOf(file.tasks)[i] && r.state === 'working'))) + 2
    plan.move(sessionId, file, t.n, Math.max(Math.min(first, file.tasks.length), Math.min(file.tasks.length, c.to)))
  }

  #list(sessionId: string): WorkList | null {
    if (!this.#o.has(sessionId)) return null
    const events = this.#o.events(sessionId), is = newest(events)
    if (!is) return null
    const began = events.findLast((e) => e.type === 'answer.started'), m = began?.type === 'answer.started' ? answerIn(events, began.messageId) : null, now = m?.state === 'streaming' ? m : null
    const shown = this.#shown(sessionId, events, is, now)
    if (!shown?.tasks.length) return null
    // What is through goes away with the next message. What can't go on doesn't stay either.
    const over = shown.from === 'pair' || shown.tasks.every((t) => t.state === 'done' || t.state === 'skipped')
    if (over && !shown.runs && events.findLastIndex((e) => e.type === 'message.user') > events.findLastIndex((e) => e.type === 'work.changed' || e.type === 'plan.task' || e.type === 'piece.changed' || e.type === 'research.changed')) return null
    return { sessionId, ...shown }
  }
  #shown(sessionId: string, events: AppEvent[], is: NonNullable<ReturnType<typeof newest>>, now: Message | null): Omit<WorkList, 'sessionId'> | null {
    if (is.kind === 'model') { const l = listOf(events); return l && ofModel(l, now) }
    if (is.kind === 'plan') {
      const run = this.#o.plan.get(sessionId), took = (id: string): number | undefined => { const e = events.findLast((x) => x.type === 'answer.done' && x.messageId === id); return e?.type === 'answer.done' ? e.stats.seconds : undefined }
      return run && ofPlan(run, this.#o.plan.read(sessionId, run.path)?.tasks ?? null, now, took)
    }
    const m = 'messageId' in is ? answerIn(events, is.messageId) : null
    if (!m) return null
    return is.kind === 'pair' ? (m.mix?.pieces?.length ? ofPair(m.mix.pieces, m) : null) : m.research ? ofResearch(m.research) : null
  }

  onEvent(e: AppEvent): void {
    if (e.type === 'session.deleted') { this.#known.delete(e.sessionId); clearTimeout(this.#due.get(e.sessionId)); this.#due.delete(e.sessionId); return }
    if (!NEWS.has(e.type) || this.#closed) return
    if (!this.#known.has(e.sessionId)) { if (!FIRST.has(e.type)) return; this.#known.set(e.sessionId, '') }
    this.soon(e.sessionId)
  }
  /** Something about it changed that is no event, such as the file of a plan. */
  soon(sessionId: string): void {
    if (this.#closed || this.#due.has(sessionId) || !this.#known.has(sessionId)) return
    const t = setTimeout(() => { this.#due.delete(sessionId); try { this.#tell(sessionId) } catch (e) { console.error('work:', e instanceof Error ? e.message : String(e)) } }, QUIET_MS)
    t.unref()
    this.#due.set(sessionId, t)
  }
  #tell(sessionId: string): void {
    if (this.#closed) return
    const list = this.#list(sessionId), text = JSON.stringify(list)
    if (this.#known.get(sessionId) === text) return
    if (list) this.#known.set(sessionId, text); else this.#known.delete(sessionId)
    this.#o.push({ sessionId, list })
  }
  close(): void { this.#closed = true; for (const t of this.#due.values()) clearTimeout(t); this.#due.clear() }
}
