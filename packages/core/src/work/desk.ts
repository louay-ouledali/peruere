import { applyEvent, type AppEvent, type EventBody, type Message, type WorkNote } from '@app/shared'
import { asText, begin, finished, listOf, several, working, written, type List } from './list.ts'
import { provenSince, untried } from './words.ts'

export const TASKS = 'tasks'
/** Calls without a word about the list, after which a model has probably forgotten it. */
const FORGOTTEN = 12
const CHANGES = new Set(['write_file', 'edit_file', 'run_command'])
const WRITE_IT = '(From the app, not from the user: this is work of several steps. Call tasks now with "list" and the steps in order, so the user can follow it. Then go on. Don\'t mention this note.)'
const MARK_IT = '(From the app, not from the user: your list of tasks still shows an earlier task as the one being done. If it is finished, call tasks with "done", then go on. Don\'t mention this note.)'

/** One answer as it is so far, from the events of a session. Only what belongs to it is put together, because a long chat holds a lot. */
export function answerIn(events: AppEvent[], messageId: string): Message | null {
  const from = events.findIndex((e) => e.type === 'answer.started' && e.messageId === messageId)
  if (from < 0) return null
  let out: Message[] = []
  for (const e of events.slice(from)) if (!('messageId' in e) || e.messageId === messageId) out = applyEvent(out, e)
  return out[0] ?? null
}

interface WorkDeskOptions { messageId: string; /** Those that still count. */ events: () => AppEvent[]; write: (e: EventBody) => void; now?: () => Date }
/** The list of tasks, as the model of one answer gets to use it. */
export class WorkDesk {
  #o: WorkDeskOptions
  #reminded = false
  /** Calls since it last said something about the list, and whether one of them changed something. */
  #quiet = 0
  #wrote = false
  /** The user wants it to rest here. The answer ends with a few words. */
  rests = false
  constructor(o: WorkDeskOptions) { this.#o = o }

  get #now(): Date { return this.#o.now?.() ?? new Date() }
  #list(): List | null { return listOf(this.#o.events()) }
  #save(tasks: WorkNote[], stops: boolean): void { this.#o.write({ type: 'work.changed', messageId: this.#o.messageId, tasks, by: 'model', ...(stops ? { stops: true } : {}) }) }
  /** A task that was left open yesterday did not take a night: the clock begins with this answer. */
  #fresh(tasks: WorkNote[]): WorkNote[] {
    const start = this.#o.events().find((e) => e.type === 'answer.started' && e.messageId === this.#o.messageId)?.at
    return start ? tasks.map((t) => (t.since && t.since < start ? { ...t, since: start } : t)) : tasks
  }

  list(titles: string[]): string {
    const old = this.#list(), tasks = written(this.#fresh(old?.tasks ?? []), titles, this.#now, old?.messageId === this.#o.messageId)
    this.#save(tasks, this.#stops(old))
    return `The user sees this list now:\n${asText(tasks)}\nBegin. After each task call this with "done".`
  }
  begin(n: number | undefined): string {
    const old = this.#need(), t = this.#task(old, n) ?? old.tasks.find((x) => x.state === 'open')
    if (!t) return 'No task is open any more.'
    if (t.state === 'skipped') throw new Error('The user skipped this task. Leave it out.')
    const tasks = begin(this.#fresh(old.tasks), t.id, this.#now)
    this.#save(tasks, this.#stops(old))
    return `Now: ${t.id}. ${t.title}`
  }
  done(n: number | undefined, callId: string): string {
    const old = this.#need(), t = this.#task(old, n) ?? working(old.tasks)
    if (!t) throw new Error(`Say with "n" which task is done.\n${asText(old.tasks)}`)
    if (t.state === 'done') return `This was marked as done before.${this.#left(old.tasks)}`
    if (t.state === 'skipped') return `The user skipped this task.${this.#left(old.tasks)}`
    const stops = this.#stops(old), tasks = finished(this.#fresh(old.tasks), t.id, this.#proven(callId), stops, this.#now)
    // Its wish is fulfilled with this, so it doesn't hold for the next one.
    this.#save(tasks, false)
    if (stops && tasks.some((x) => x.state === 'open')) { this.rests = true; return `Task ${t.id} is done. The user wants you to stop here.` }
    const calls = answerIn(this.#o.events(), this.#o.messageId)?.steps?.flatMap((s) => s.calls) ?? []
    return `Task ${t.id} is done.${untried(calls).length ? ' But nothing was run since your last change, so nobody knows yet whether it works.' : ''}${this.#left(tasks)}`
  }

  #need(): List { const l = this.#list(); if (!l) throw new Error('There is no list yet. Write it first with "list".'); return l }
  #task(l: List, n: number | undefined): WorkNote | undefined {
    if (n === undefined) return undefined
    const t = l.tasks.find((x) => x.id === String(n))
    if (!t) throw new Error(`There is no task ${n}.\n${asText(l.tasks)}`)
    return t
  }
  /** The wish to stop belongs to the answer in which the user said it. */
  #stops(l: List | null): boolean { return !!l?.stops && l.messageId === this.#o.messageId }
  #left(tasks: WorkNote[]): string {
    const now = working(tasks), open = tasks.filter((t) => t.state === 'open')
    return now ? ` Now: ${now.id}. ${now.title}${open.length ? `. Still open: ${open.map((t) => t.id).join(', ')}` : '. It is the last one'}` : open.length ? ` Still open:\n${asText(open)}` : ' All tasks are done.'
  }
  /** Whether a check has passed since the last word about the list. Several words in a row speak of the same work. */
  #proven(callId: string): boolean {
    const m = answerIn(this.#o.events(), this.#o.messageId), steps = m?.steps ?? [], calls = steps.flatMap((s) => s.calls)
    let from = calls.findIndex((c) => c.id === callId)
    if (from < 0) return false
    while (from > 0 && calls[from - 1]!.tool === TASKS) from--
    while (from > 0 && calls[from - 1]!.tool !== TASKS) from--
    return provenSince(steps, from)
  }

  /** The model called this tool. */
  saw(tool: string): void { if (tool === TASKS) { this.#quiet = 0; this.#wrote = false } else { this.#quiet++; if (CHANGES.has(tool)) this.#wrote = true } }
  /** One unseen line, once in an answer: that a list would help, or that it was forgotten. null: nothing to say. */
  reminder(asked: string): string | null {
    if (this.#reminded || !this.#wrote) return null
    const l = this.#list(), mine = l?.messageId === this.#o.messageId, open = !!l && l.tasks.some((t) => t.state === 'open' || t.state === 'working')
    const say = mine ? (open && working(l.tasks) && this.#quiet >= FORGOTTEN ? MARK_IT : null) : !open && several(asked) ? WRITE_IT : null
    if (say) this.#reminded = true
    return say
  }
}
