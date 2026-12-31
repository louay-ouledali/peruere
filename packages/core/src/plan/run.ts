import { randomUUID } from 'node:crypto'
import { runOf, type AppEvent, type EventBody, type FileChange, type Half, type Haste, type Message, type MixPiece, type PlanCheck, type PlanLight, type PlanRun, type PlanTask, type PlanText, type RunTask, type TaskState } from '@app/shared'
import type { Place } from '../agent/place.ts'
import { Halted } from '../engine/engine.ts'
import type { PieceEnd } from '../mix/piece.ts'
import { message } from '../util/text.ts'
import { readPlan, scriptsOf, sizeOf, tickPlan } from './files.ts'
import { doubtful, doubtIn } from './proof.ts'
import { readTasks } from './read.ts'
import { AT_ONCE, readFaults, secondOrder, unread } from './second.ts'
import { shareOut, type Speed } from './share.ts'

/** What the chat lends to one task. */
export interface Bench {
  messageId: string
  signal: AbortSignal
  /** Who may do work here. With a pair whose files stay on this computer it is only the light one. */
  halves: Half[]
  /** One try, from an empty memory to a report. */
  once: (piece: MixPiece, half: Half, before?: string) => Promise<PieceEnd>
  /** Runs a check, with the same questions as every command. */
  prove: (command: string, half: Half) => Promise<{ ok: boolean; refused: boolean; output: string }>
  /** The folder as it is now, and what differs between two such moments. null: that can't be told. */
  shot: () => Promise<string | null>
  between: (from: string, to: string) => Promise<FileChange[] | null>
  /** The strong one reads something from an empty memory, without tools. */
  read: (order: string, half?: Half) => Promise<string>
}
/** Does the task and gives back what the user reads about it. */
export type Job = (bench: Bench) => Promise<string>
interface PlanRunsOptions {
  place: (sessionId: string) => Place
  /** Those that still count. */
  events: (sessionId: string) => AppEvent[]
  messages: (sessionId: string) => Message[]
  write: (sessionId: string, e: EventBody) => void
  /** An answer of its own for each task. `words`: a message of the user comes before it. */
  task: (sessionId: string, o: { title: string; path: string; words?: { text: string; title: string }; light?: PlanLight }, job: Job) => { messageId: string; finished: Promise<void> }
  stop: (sessionId: string) => void
  push: (sessionId: string, run: PlanRun | null) => void
  /** The pair of the chat, when it has one. Its light one runs beside the strong one, so nothing has to be loaded. `words`: files never go to the strong one. */
  pair: (sessionId: string) => 'needed' | 'words' | null
  /** What an answer changed, with the differences. */
  changes: (sessionId: string, messageId: string) => Promise<FileChange[]>
  /** What was measured on this computer. null where nothing was. */
  speeds: (sessionId: string, light: PlanLight) => { strong: Speed | null; light: Speed | null }
  proven: (light: PlanLight, task: PlanTask) => boolean
  /** Whether the light one managed a task, as its check says. */
  learn: (light: PlanLight, ok: boolean, m: Message) => void
  /** The map of the project, or ''. */
  map: (sessionId: string) => string
  /** The window of the strong one, in tokens. */
  window: (sessionId: string) => number
  /** A break between two tasks. It ends early when `stop` says so. */
  rest: (sessionId: string, haste: Haste, stop: () => boolean) => Promise<void>
}
type Head = Pick<PlanRun, 'id' | 'path' | 'light' | 'haste'>
interface Live { path: string; /** The text of the file as the app or the user in the window left it. */ mark: string; pausing: boolean; /** The task that runs now. */ key: string | null; /** It shall not be finished. */ skip: boolean; /** What the light one does now, before the strong one comes back. */ batch: Set<string> | null }

/** A name for each task that stays the same when lines move. */
export function keysOf(tasks: Pick<PlanTask, 'title'>[]): string[] { const had = new Map<string, number>(); return tasks.map(({ title }) => { const n = (had.get(title) ?? 0) + 1; had.set(title, n); return n > 1 ? `#${n} ${title}` : title }) }

/** Tokens the strong one reads again when it comes back: its instructions and tools. */
const AGAIN = 7_000
const RESTS: ReadonlySet<TaskState> = new Set(['look', 'unchecked', 'failed', 'refused', 'skipped'])
interface Stand { task: PlanTask; key: string; entry: RunTask | undefined; /** Nothing is left to do. A box in the file counts more than what the app remembers, so taking a tick away opens a task again. */ over: boolean; /** What needs it may begin. */ clear: boolean }
function standOf(tasks: PlanTask[], entries: RunTask[]): Stand[] {
  const keys = keysOf(tasks)
  return tasks.map((task, i) => { const entry = entries.find((e) => e.key === keys[i]), over = task.done || (!task.box && entry?.state === 'done'); return { task, key: keys[i]!, entry, over, clear: over || entry?.state === 'unchecked' || entry?.state === 'skipped' } })
}
/** The first open task that needs nothing which is still open. */
export function nextTask(tasks: PlanTask[], entries: RunTask[], wanted: (task: PlanTask, key: string, entry: RunTask | undefined) => boolean = () => true): { task: PlanTask; key: string } | null {
  const all = standOf(tasks, entries), next = all.find((s) => !s.over && !(s.entry && RESTS.has(s.entry.state)) && s.task.after.every((n) => all[n - 1]?.clear !== false) && wanted(s.task, s.key, s.entry))
  return next ? { task: next.task, key: next.key } : null
}
/** How it stands when no task can begin. */
export function endOf(tasks: PlanTask[], entries: RunTask[]): { state: 'waits' | 'done'; why?: string } {
  const left = standOf(tasks, entries).filter((s) => !s.over), is = (state: TaskState): number => left.filter((s) => s.entry?.state === state).length, say = (n: number, one: string, more: string): string => (n ? (n === 1 ? one : `${n} ${more}`) : '')
  const look = is('look'), blocked = left.filter((s) => !s.entry || !RESTS.has(s.entry.state)).length
  const why = [say(look, 'One task waits for you to look at it.', 'tasks wait for you to look at them.'), say(is('failed') + is('refused'), 'One task did not work out.', 'tasks did not work out.'), say(is('unchecked'), 'One task has no check.', 'tasks have no check.'), say(blocked, 'One task needs another one first.', 'tasks need another one first.')].filter(Boolean).join(' ')
  return { state: look ? 'waits' : 'done', ...(why ? { why } : {}) }
}
/** What the light one may do in one go, by the names of the tasks. */
export function batchOf(tasks: PlanTask[], entries: RunTask[], o: Pick<Parameters<typeof shareOut>[0], 'strong' | 'light' | 'window' | 'size' | 'proven' | 'haste'>): Set<string> {
  const all = standOf(tasks, entries), closed = new Set(all.flatMap((s) => (s.over || s.entry?.up || (s.entry && RESTS.has(s.entry.state)) ? [s.task.n] : [])))
  const { light } = shareOut({ ...o, tasks, closed, clear: new Set(all.flatMap((s) => (s.clear ? [s.task.n] : []))), again: AGAIN })
  return new Set(light.map((n) => all[n - 1]!.key))
}
/** Who tries it, in order. Without a check that code can run nobody would notice a mistake of the light one, so it doesn't get such a task by itself. */
export function triesFor(task: Pick<PlanTask, 'who' | 'check'>, have: Half[]): Half[] {
  if (have.length < 2) return [have[0]!, have[0]!]
  return task.who === 'strong' || (task.who !== 'light' && task.check?.kind !== 'command') ? ['strong', 'strong'] : ['light', 'light', 'strong']
}

const clip = (t: string, most: number): string => (t.length <= most ? t : `${t.slice(0, most)} [...]`), tail = (t: string, most: number): string => (t.length <= most ? t : `[...] ${t.slice(-most)}`)
/** All that whoever does the task knows: the goal, the task, and what was done before it. */
export function orderFor(task: PlanTask, plan: PlanText, entries: RunTask[], map = ''): string {
  const { title, intro } = readTasks(plan.text), all = standOf(plan.tasks, entries), done = all.filter((s) => s.task.n !== task.n && s.entry?.report && (s.over || s.entry.state === 'look' || s.entry.state === 'unchecked'))
  const needed = done.filter((s) => task.after.includes(s.task.n)), notes = [...new Set([...needed, ...done.slice(-3)])]
  return [`This is one task of a plan.${title ? ` The plan: ${title}` : ''}${intro ? `\n${clip(intro, 3_000)}` : ''}`, `Your task:\n${task.title}${task.text ? `\n${clip(task.text, 6_000)}` : ''}`,
    notes.length ? `What was done before:\n${notes.map((s) => `- ${s.task.title}: ${clip(s.entry!.report!.replace(/\s+/g, ' '), 400)}`).join('\n')}` : '', `The plan itself is in ${plan.path}. The app keeps it, so don't change that file.`, map].filter(Boolean).join('\n\n')
}
/** What the user reads below a task. It says what the app saw, not what the model believes. */
function saying(state: TaskState, check: PlanCheck | null, report: string, proved: boolean | null, { tests = [], unsure }: Pick<RunTask, 'tests' | 'unsure'>): string {
  const doubt = [tests.length ? `These files decide what a check tests, and they were changed: ${tests.join(', ')}.` : '', unsure ? 'The app could not see all files that were changed.' : ''].filter(Boolean).join(' ')
  const last = state === 'done' ? `The check \`${check!.text.replaceAll('\n', '; ')}\` passed.` : state === 'look' && proved ? `The check \`${check!.text.replaceAll('\n', '; ')}\` passed, but that proves little yet. ${doubt} Look at it before it counts as done.` : state === 'look' ? `Still to be looked at: ${check!.text}` : state === 'unchecked' ? 'The plan names no check for this task, so nobody has tested it.'
    : state === 'refused' ? 'The task ended here, because a step of it was not allowed.' : proved === false ? `The check \`${check!.text.replaceAll('\n', '; ')}\` failed.` : 'This task was not finished.'
  return [report.trim(), last].filter(Boolean).join('\n\n')
}

const headOf = ({ id, path, light, haste }: Head): Head => ({ id, path, ...(light ? { light } : {}), ...(haste ? { haste } : {}) })

/** Carries out plans: one task after the other, each as an answer of its own. Nothing goes on after a restart without a click. */
export class PlanRuns {
  #o: PlanRunsOptions
  #live = new Map<string, Live>()
  #ends = new Set<Promise<void>>()
  constructor(o: PlanRunsOptions) { this.#o = o }

  get(sessionId: string): PlanRun | null {
    const run = runOf(this.#o.events(sessionId)), live = this.#live.get(sessionId)
    if (!run || run.state !== 'working') return run
    if (live) return live.pausing ? { ...run, state: 'pausing' } : run
    return { ...run, state: 'paused', why: 'The app was closed in the middle of it.', tasks: run.tasks.map((t) => (t.state === 'working' ? { ...t, state: 'stopped' } : t)) }
  }
  /** `finished` is there for tests and for a clean end. */
  start(sessionId: string, path: string, mark: string, how: Pick<PlanRun, 'light' | 'haste'> = {}): { finished: Promise<void> } {
    this.#rests(sessionId)
    const plan = readPlan(this.#o.place(sessionId), path)!
    if (plan.mark !== mark) throw new Error('The file has just changed. Look again, then start it.')
    if (!nextTask(plan.tasks, [])) throw new Error(plan.tasks.length ? 'No task of this plan can begin. All are done, or each needs another one first.' : 'There are no tasks in this file.')
    return this.#go(sessionId, { id: randomUUID(), path: plan.path, ...how }, { text: 'Carry out the plan.', title: readTasks(plan.text).title || plan.path })
  }
  goOn(sessionId: string): { finished: Promise<void> } {
    this.#rests(sessionId)
    const run = this.#need(sessionId)
    return this.#go(sessionId, run, { text: 'Go on with the plan.', title: run.path })
  }
  /** From the next task on. */
  how(sessionId: string, change: { light?: PlanLight | null; haste?: Haste }): void {
    const run = runOf(this.#o.events(sessionId))
    if (!run) throw new Error('No plan was started here.')
    const { tasks: _, light, ...old } = run, next = change.light === undefined ? light : change.light ?? undefined, live = this.#live.get(sessionId)
    if (live && next?.modelId !== light?.modelId) live.batch = null
    this.#o.write(sessionId, { type: 'plan.run', run: { ...old, ...(next ? { light: next } : {}), ...(change.haste ? { haste: change.haste } : {}) } })
    this.#tell(sessionId)
  }
  /** Nothing new begins. Without a name: in no chat, because the app ends. */
  halt(sessionId?: string): void { for (const [id, live] of this.#live) if (sessionId === undefined || id === sessionId) live.pausing = true }
  pause(sessionId: string): void { const live = this.#live.get(sessionId); if (!live) throw new Error('No plan is running here.'); live.pausing = true; this.#tell(sessionId) }
  /** It goes on after the task that runs now, after all. */
  carryOn(sessionId: string): void { const live = this.#live.get(sessionId); if (!live) throw new Error('No plan is running here.'); live.pausing = false; this.#tell(sessionId) }
  /** Skips a task, has it done again, or takes the user's word that it is right. */
  steer(sessionId: string, key: string, what: 'skip' | 'redo' | 'right', note?: string): { finished: Promise<void> } | null {
    const run = this.#need(sessionId), live = this.#live.get(sessionId), entry = run.tasks.find((t) => t.key === key)
    if (live?.key === key) {
      if (what !== 'skip') throw new Error('This task is running. Stop it first, or wait.')
      live.skip = true; this.#o.stop(sessionId)
      return null
    }
    const place = this.#o.place(sessionId), plan = readPlan(place, run.path)!, at = keysOf(plan.tasks).indexOf(key), task = plan.tasks[at]
    if (!task) throw new Error('This task is no longer in the plan.')
    if (what === 'right' && entry?.state !== 'look' && entry?.state !== 'unchecked') throw new Error('There is nothing to look at in this task.')
    const known: Omit<RunTask, 'state'> = entry ?? { key, title: task.title, tries: 0 }, { note: _, tests = [], unsure: doubt, settled: _s, up: _up, ...old } = known
    this.#save(sessionId, run.id, { ...old, state: what === 'skip' ? 'skipped' : what === 'right' ? 'done' : 'open', ...(what === 'right' ? { settled: tests, ...(doubt ? { unsure: true as const } : {}) } : {}), ...(what === 'redo' ? { tries: 0, ...(note?.trim() ? { note: `The user looked at it and says: ${note.trim()}` } : {}) } : {}) })
    if (task.box && what !== 'skip') this.#tick(sessionId, run.path, plan, task.line, what === 'right')
    if (live || run.state === 'paused') return null
    // It rested only because of this. The click is the word to go on.
    const { tasks } = this.#need(sessionId), now = readPlan(place, run.path)!.tasks
    if (nextTask(now, tasks)) return this.goOn(sessionId)
    this.#rest(sessionId, run, endOf(now, tasks))
    return null
  }
  /** The user changed the file in the window, so it is no surprise. */
  saw(sessionId: string, path: string, before: string, after: string): void { const live = this.#live.get(sessionId); if (live?.path === path && live.mark === before) live.mark = after }
  /** The changes of an answer were taken back. If it was a task, it is open again, but it isn't done anew by itself. */
  undone(sessionId: string, messageId: string): void {
    const run = this.get(sessionId), entry = run?.tasks.find((t) => t.messageId === messageId)
    if (!run || !entry) return
    const { tests: _, unsure: _u, settled: _s, ...old } = entry
    this.#save(sessionId, run.id, { ...old, state: 'skipped' })
    try { const plan = readPlan(this.#o.place(sessionId), run.path)!, task = plan.tasks[keysOf(plan.tasks).indexOf(entry.key)]; if (task?.box) this.#tick(sessionId, run.path, plan, task.line, false) } catch { /* the plan is gone, and then no tick is wrong */ }
  }

  /** After all answers were stopped: what is still to be written down is written. */
  async close(): Promise<void> { await Promise.all(this.#ends) }

  #rests(sessionId: string): void { if (this.#live.has(sessionId)) throw new Error('A plan is running here already.') }
  #need(sessionId: string): PlanRun { const run = this.get(sessionId); if (!run) throw new Error('No plan was started here.'); return run }
  #tell(sessionId: string): void { this.#o.push(sessionId, this.get(sessionId)) }
  #save(sessionId: string, run: string, task: RunTask): void { this.#o.write(sessionId, { type: 'plan.task', run, task: { ...task } }); this.#tell(sessionId) }
  #rest(sessionId: string, run: Head, to: { state: 'paused' | 'waits' | 'done'; why?: string }): void { const now = runOf(this.#o.events(sessionId)); this.#o.write(sessionId, { type: 'plan.run', run: { ...headOf(now?.id === run.id ? now : run), ...to } }); this.#tell(sessionId) }
  #tick(sessionId: string, path: string, plan: PlanText, line: number, done: boolean): void { this.saw(sessionId, path, plan.mark, tickPlan(this.#o.place(sessionId), path, plan.mark, line, done).mark) }

  #go(sessionId: string, head: Head, words: { text: string; title: string }): { finished: Promise<void> } {
    const live: Live = { path: head.path, mark: '', pausing: false, key: null, skip: false, batch: null }, run = headOf(head)
    this.#live.set(sessionId, live)
    const work = async (): Promise<void> => {
      let to: { state: 'paused' | 'waits' | 'done'; why?: string } | null
      try {
        this.#o.write(sessionId, { type: 'plan.run', run: { ...run, state: 'working' } }); this.#tell(sessionId)
        to = await this.#all(sessionId, run, live, words)
      } catch (e) { to = { state: 'paused', why: message(e) } }
      this.#live.delete(sessionId)
      if (to) this.#rest(sessionId, run, to)
    }
    const finished = work(), end: Promise<void> = finished.catch(() => {}).finally(() => this.#ends.delete(end))
    this.#ends.add(end)
    return { finished }
  }
  /** null: the chat is gone, or the user went back to before the plan began. */
  async #all(sessionId: string, run: Head, live: Live, words: { text: string; title: string }): Promise<{ state: 'paused' | 'waits' | 'done'; why?: string } | null> {
    for (let first = true; ; first = false) {
      let now = runOf(this.#o.events(sessionId))
      if (now?.id !== run.id) return null
      if (!first && !live.pausing && nextTask(readPlan(this.#o.place(sessionId), run.path)!.tasks, now.tasks)) {
        await this.#o.rest(sessionId, now.haste ?? 'normal', () => live.pausing)
        // The user may have changed something during the break.
        now = runOf(this.#o.events(sessionId))
        if (now?.id !== run.id) return null
      }
      if (live.pausing) return { state: 'paused' }
      // Read anew before each task, so whatever the user changes in the file counts from the next one on.
      const plan = readPlan(this.#o.place(sessionId), run.path)!, turn = this.#turn(sessionId, live, plan, now), say = first ? words : undefined
      live.mark = plan.mark
      const due = turn.half === 'light' ? [] : unread(now.tasks).slice(0, AT_ONCE)
      if (due.length && this.#o.pair(sessionId) !== 'words') {
        const rests = await this.#second(sessionId, run, plan, due, say)
        if (rests) return { state: 'paused' }
        continue
      }
      const { next } = turn
      if (!next) return endOf(plan.tasks, now.tasks)
      const rests = await this.#one(sessionId, run, live, plan, now, next, turn.tries, say)
      if (rests) return { state: 'paused', ...(rests.why ? { why: rests.why } : {}) }
    }
  }
  /** Which task comes now, and who tries it. */
  #turn(sessionId: string, live: Live, plan: PlanText, now: PlanRun): { next: { task: PlanTask; key: string } | null; /** null: as the chat's own pair does it. */ tries: Half[] | null; half: Half } {
    const next = nextTask(plan.tasks, now.tasks)
    if (this.#o.pair(sessionId)) return { next, tries: null, half: next && triesFor(next.task, ['light', 'strong'])[0] === 'light' && unread(now.tasks).length < AT_ONCE ? 'light' : 'strong' }
    const { light } = now, place = this.#o.place(sessionId)
    if (light) for (const fresh of [false, true]) {
      // First the strong one reads what the last batch did, then it is worked out anew.
      if (fresh && unread(now.tasks).length) break
      if (fresh) live.batch = batchOf(plan.tasks, now.tasks, { ...this.#o.speeds(sessionId, light), window: light.contextTokens, size: (t) => sizeOf(place, t), proven: (t) => this.#o.proven(light, t), haste: now.haste ?? 'normal' })
      const mine = live.batch?.size ? nextTask(plan.tasks, now.tasks, (t, key, entry) => live.batch!.has(key) && t.who !== 'strong' && !entry?.up) : null
      if (mine) return { next: mine, tries: ['light', 'light'], half: 'light' }
      live.batch = null
    }
    const up = next && now.tasks.find((t) => t.key === next.key)?.up
    return { next, tries: up ? ['strong'] : ['strong', 'strong'], half: 'strong' }
  }
  /** The strong one reads what the light one did. A task with a fault is open again, with the fault as a note. The plan file gets no new lines, because others count its tasks. */
  async #second(sessionId: string, run: Head, plan: PlanText, due: RunTask[], words?: { text: string; title: string }): Promise<boolean> {
    const keys = keysOf(plan.tasks), all: { entry: RunTask; task: PlanTask; changes: FileChange[] }[] = []
    for (const entry of due) { const task = plan.tasks[keys.indexOf(entry.key)], changes = task ? await this.#o.changes(sessionId, entry.messageId!).catch(() => []) : []; if (task && changes.length) all.push({ entry, task, changes }) }
    let faults = new Map<number, string>()
    if (all.length) {
      const { title, intro } = readTasks(plan.text), room = Math.min(120_000, Math.max(4_000, (this.#o.window(sessionId) - 8_000) * 2))
      const led = this.#o.task(sessionId, { title: 'A second look', path: run.path, ...(words ? { words } : {}) }, async (b) => {
        faults = readFaults(await b.read(secondOrder([title, intro].filter(Boolean).join('\n'), all, room)), all.length)
        return faults.size ? `Read again: ${all.length === 1 ? 'one task' : `${all.length} tasks`}. These are done once more:\n\n${[...faults].map(([i, f]) => `- **${all[i]!.task.title}:** ${f}`).join('\n')}` : `Read again: ${all.length === 1 ? 'one task' : `${all.length} tasks`}. No fault was found.`
      })
      await led.finished
      const m = this.#o.messages(sessionId).find((x) => x.id === led.messageId)
      if (!m || m.state === 'stopped') return true
      // When it could not be read, the checks still stand. It isn't tried for ever.
      if (m.state !== 'done') faults = new Map()
    }
    const now = runOf(this.#o.events(sessionId)), doubt = doubtIn(this.#o.events(sessionId))
    if (now?.id !== run.id) return false
    for (const entry of due) {
      const is = now.tasks.find((t) => t.key === entry.key), at = all.findIndex((x) => x.entry.key === entry.key), fault = faults.get(at)
      // The user may have said something about it meanwhile. That counts more.
      if (!is || is.messageId !== entry.messageId || is.state !== entry.state) continue
      const { note: _, tests, ...old } = is, second = { times: (is.second?.times ?? 0) + 1, of: entry.messageId! }
      this.#save(sessionId, run.id, { ...old, second, ...(tests ? { tests: tests.filter((f) => doubt.tests.includes(f)) } : {}), ...(fault ? { state: 'open', note: `It was done once, but a second look found this fault: ${fault}\nThe work so far is still there. Repair it.` } : {}) })
      if (!fault) continue
      const file = readPlan(this.#o.place(sessionId), run.path)!, task = file.tasks[keysOf(file.tasks).indexOf(entry.key)]
      if (task?.box && task.done) this.#tick(sessionId, run.path, file, task.line, false)
    }
    return false
  }
  async #one(sessionId: string, run: Head, live: Live, plan: PlanText, { tasks: entries, light }: PlanRun, { task, key }: { task: PlanTask; key: string }, tries: Half[] | null, words?: { text: string; title: string }): Promise<{ why?: string } | null> {
    const { check } = task, command = check?.kind === 'command' ? check.text : null, order = orderFor(task, plan, entries, this.#o.map(sessionId))
    const old = entries.find((e) => e.key === key), entry: RunTask = { key, title: task.title, state: 'working', tries: 0, ...(check ? { check } : {}), ...(old?.second ? { second: old.second } : {}) }
    const at: { ended: TaskState | null } = { ended: null }
    let before = old?.note
    live.key = key; live.skip = false
    const job: Job = async (b) => {
      entry.messageId = b.messageId
      let report = '', proved: boolean | null = null, first: string | null = null, unsure = false
      const place = this.#o.place(sessionId), found = new Set<string>()
      /** Compares the folder before and after a try, without what the check itself writes. Commands that go on in the background are seen this way too. */
      const watch = async (from: string | null): Promise<void> => {
        const to = await b.shot(), [now, whole] = from && first && to ? [await b.between(from, to), from === first ? null : await b.between(first, to)] : [null, null]
        if (!now || (from !== first && !whole)) unsure = true
        for (const f of doubtful(now ?? [], task, scriptsOf(place))) found.add(f)
        // What a later try put back as it was is no change.
        if (whole) for (const f of found) if (!whole.some((c) => c.path === f)) found.delete(f)
        const before = doubtIn(this.#o.events(sessionId), b.messageId)
        entry.tests = [...new Set([...before.tests, ...found])].sort()
        if (unsure || before.unsure) entry.unsure = true
      }
      for (const by of tries ?? triesFor(task, b.halves)) {
        Object.assign(entry, { by, tries: entry.tries + 1 })
        // While it works nothing of what it changes has been compared, and after a sudden end of the app that has to be seen.
        const { tests: _, unsure: _u, ...bare } = entry
        this.#save(sessionId, run.id, bare)
        const from = await b.shot()
        first ??= from
        let r: PieceEnd
        try { r = await b.once({ id: 'task', title: task.title, what: order, ...(task.files.length ? { where: task.files.join('\n') } : {}), ...(check ? { check: check.text } : {}), state: 'working', by, tries: entry.tries } as MixPiece, by, before) } catch (e) {
          b.signal.throwIfAborted()
          if (e instanceof Halted) throw e
          r = { ok: false, refused: false, gaveUp: true, report: message(e), unchecked: false, files: [] }
        } finally { await watch(from) }
        b.signal.throwIfAborted()
        report = r.report; proved = null
        // Nobody gets around a no of the user by trying again.
        if (r.refused) { at.ended = 'refused'; break }
        if (command) {
          const c = await b.prove(command, by)
          b.signal.throwIfAborted()
          if (c.refused) { at.ended = 'refused'; break }
          proved = c.ok
          // A check that passes says little when the one who did the work says that it isn't finished.
          if (c.ok && !r.gaveUp) { at.ended = entry.tests?.length || entry.unsure ? 'look' : 'done'; break }
          before = c.ok ? report : `${clip(report, 1_200)}\nThen the app ran the check, and it failed:\n${tail(c.output, 1_600)}`
        } else if (r.ok) { at.ended = check ? 'look' : 'unchecked'; break } else before = report
      }
      at.ended ??= 'failed'
      entry.report = clip(report, 600)
      // Loading the strong one for this alone would take too long. It comes after the batch.
      if (at.ended === 'failed' && tries && entry.by === 'light') { at.ended = 'open'; Object.assign(entry, { up: true, ...(before ? { note: before } : {}) }); return `${report.trim()}\n\nThe light model could not do it, so the strong one takes it later.` }
      return saying(at.ended, check, report, proved, entry)
    }
    try {
      const led = this.#o.task(sessionId, { title: task.title, path: run.path, ...(words ? { words } : {}), ...(light ? { light } : {}) }, job)
      await led.finished
      const m = this.#o.messages(sessionId).find((x) => x.id === led.messageId)
      if (!m) return null
      // Only what a check has judged is a proof, for it or against it.
      if (light && tries && command && entry.by === 'light' && m.state === 'done' && (at.ended === 'done' || at.ended === 'open')) this.#o.learn(light, at.ended === 'done', m)
      if (!at.ended || m.state !== 'done') {
        this.#save(sessionId, run.id, { ...entry, state: live.skip ? 'skipped' : 'stopped' })
        return live.skip ? null : m.state === 'failed' && m.error ? { why: m.error } : {}
      }
    } finally { live.key = null }
    const place = this.#o.place(sessionId), now = readPlan(place, run.path)!, moved = now.mark !== live.mark, same = now.tasks[keysOf(now.tasks).indexOf(key)]
    // The check was changed while the old one ran, so that one proves nothing any more.
    if (at.ended === 'done' && same && same.check?.text !== check?.text) at.ended = 'unchecked'
    this.#save(sessionId, run.id, { ...entry, state: at.ended })
    if (at.ended === 'done' && same?.box && !same.done) this.#tick(sessionId, run.path, now, same.line, true)
    if (at.ended === 'refused') return { why: 'A step of the last task was not allowed.' }
    return moved ? { why: 'The plan was changed outside of this window while a task was running. Look at it, then go on.' } : null
  }
}
