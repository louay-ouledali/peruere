import type { AppEvent, WorkChange, WorkNote } from '@app/shared'

/** The list a model keeps of its own work. Each function gives back a new list and touches nothing. Its numbers stay with the tasks when their order changes, so a number a model has in mind never points to another task. */

const MOST_TASKS = 40
const LONGEST = 160
export interface List { tasks: WorkNote[]; /** Rest after the task that is being done. */ stops: boolean; /** The answer in which it was changed last. */ messageId: string; seq: number }

/** The list as the events leave it, or null when there is none. */
export function listOf(events: AppEvent[]): List | null {
  const e = events.findLast((x) => x.type === 'work.changed')
  return e?.type === 'work.changed' && !e.gone && e.tasks.length ? { tasks: e.tasks, stops: !!e.stops, messageId: e.messageId, seq: e.seq } : null
}
export const isOpen = (t: Pick<WorkNote, 'state'>): boolean => t.state === 'open' || t.state === 'working'
export const working = (tasks: WorkNote[]): WorkNote | undefined => tasks.find((t) => t.state === 'working')

/** One line, without the number or the box a model likes to write in front. */
export function titleIn(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim().replace(/^(?:[-+*]\s+)?(?:\[[ xX]?\]\s*)?(?:\d{1,2}[.)]\s+)?/, '').trim()
  return t.length > LONGEST ? `${t.slice(0, LONGEST - 1).trimEnd()}…` : t
}
const same = (a: string, b: string): boolean => a.toLowerCase().replace(/[\s.!]+$/, '') === b.toLowerCase().replace(/[\s.!]+$/, '')
const nextId = (tasks: WorkNote[]): number => Math.max(0, ...tasks.map((t) => Number(t.id) || 0)) + 1
const spent = (t: WorkNote, now: Date): number => (t.seconds ?? 0) + (t.since ? Math.max(0, Math.round((now.getTime() - Date.parse(t.since)) / 1_000)) : 0)
/** It is no longer the one being done. */
function rest(t: WorkNote, state: WorkNote['state'], now: Date): WorkNote { const { since: _, proven: _p, ...bare } = t, seconds = spent(t, now); return { ...bare, state, ...(seconds ? { seconds } : {}) } }
function begun(t: WorkNote, now: Date): WorkNote { const { proven: _, ...bare } = t; return { ...bare, state: 'working', since: now.toISOString() } }

/** This task is the one being done now, and no other. */
export function begin(tasks: WorkNote[], id: string, now: Date): WorkNote[] { return tasks.map((t) => (t.id === id ? (t.state === 'working' ? t : begun(t, now)) : t.state === 'working' ? rest(t, 'open', now) : t)) }
/** The next open one after this place, else the first open one. */
function goOn(tasks: WorkNote[], after: number, now: Date): WorkNote[] {
  if (working(tasks)) return tasks
  const next = tasks.find((t, i) => i > after && t.state === 'open') ?? tasks.find((t) => t.state === 'open')
  return next ? begin(tasks, next.id, now) : tasks
}

/**
 * The model wrote its list, new or once more. What it calls the same stays the same, with its state. `again`: it is still the same piece of work, so what is done stays in view.
 * What the user added and nobody has done yet always stays.
 */
export function written(old: WorkNote[], titles: string[], now: Date, again: boolean): WorkNote[] {
  const wanted: string[] = []
  for (const raw of titles) { const t = titleIn(raw); if (t && !wanted.some((x) => same(x, t))) wanted.push(t) }
  if (!wanted.length) throw new Error('The list is empty. Give the tasks in order, a few words each.')
  if (wanted.length > MOST_TASKS) throw new Error(`These are too many tasks. ${MOST_TASKS} are the most: put small steps together.`)
  const found = wanted.map((title) => old.find((t) => same(t.title, title))), known = again || found.some(Boolean)
  const kept = known ? old : []
  let id = nextId(old.some((t) => t.own && isOpen(t)) ? old : kept)
  const list = wanted.map((title, i): WorkNote => { const was = found[i]; return was ?? { id: String(id++), title, state: 'open' } })
  const before = kept.filter((t) => !list.includes(t) && t.state === 'done'), own = old.filter((t) => !list.includes(t) && t.own && isOpen(t))
  return goOn([...before, ...list, ...own], before.length - 1, now)
}
/** Done, as the model says. `proven` is what the app has seen. `stops`: the next one doesn't begin. */
export function finished(tasks: WorkNote[], id: string, proven: boolean, stops: boolean, now: Date): WorkNote[] {
  const at = tasks.findIndex((t) => t.id === id), done = tasks.map((t, i) => (i === at ? { ...rest(t, 'done', now), ...(proven ? { proven: true as const } : {}) } : t))
  return stops ? done : goOn(done, at, now)
}

/** What the user changes. A sentence for them when it can't be done. */
export function changed(tasks: WorkNote[], c: Exclude<WorkChange, { do: 'stop' | 'close' }>, now: Date): WorkNote[] {
  if (c.do === 'add') {
    const title = titleIn(c.title)
    if (!title) throw new Error('Write a few words first.')
    if (tasks.length >= MOST_TASKS) throw new Error('This list is full. Skip something first.')
    return [...tasks, { id: String(nextId(tasks)), title, state: 'open', own: true }]
  }
  const at = tasks.findIndex((t) => t.id === c.id), t = tasks[at]
  if (!t) throw new Error('This task is no longer in the list.')
  if (c.do === 'words') {
    const title = titleIn(c.title)
    if (!title) throw new Error('Write a few words first.')
    if (t.state === 'done') throw new Error('This one is done already.')
    return tasks.with(at, { ...t, title, own: true })
  }
  if (c.do === 'move') {
    if (t.state !== 'open') throw new Error('Only a task that has not begun can be moved.')
    // What is done or being done stays where it is, so a task never lands in the past.
    const left = tasks.filter((x) => x !== t), first = left.findLastIndex((x) => x.state === 'done' || x.state === 'working') + 1, to = Math.max(first, Math.min(left.length, c.to - 1))
    return [...left.slice(0, to), t, ...left.slice(to)]
  }
  if (c.do === 'skip') {
    if (!isOpen(t)) throw new Error('This one is not open any more.')
    const next = tasks.with(at, rest(t, 'skipped', now))
    return t.state === 'working' ? goOn(next, at, now) : next
  }
  if (t.state !== 'skipped') throw new Error('This task was not skipped.')
  return tasks.with(at, { ...t, state: 'open' })
}

const SAID: Record<WorkNote['state'], string> = { open: '', working: ', being done now', done: ', done', skipped: ', skipped by the user' }
/** The list as a model reads it. */
export const asText = (tasks: WorkNote[]): string => tasks.map((t) => `${t.id}. ${t.title}${SAID[t.state]}`).join('\n')
/** What a model hears after the user changed something. */
export const toldChange = (e: { tasks: WorkNote[]; stops?: true; gone?: true }): string => (e.gone ? '(I put your list of tasks away. Go on without it.)'
  : `(I changed your list of tasks. This is how it is now, in this order:\n${asText(e.tasks)}${e.stops ? '\nStop after the task that is being done.' : ''})`)

const DEED = /^(?:(?:and|also|then|now|please|finally|und|auch|dann|bitte|et|puis)\s+)*(?:add|build|change|check|clean|commit|convert|copy|create|delete|document|download|draw|edit|explain|export|extend|fill|find|fix|implement|import|improve|install|look|make|merge|move|open|put|read|refactor|remove|rename|repair|replace|run|search|send|set|show|sort|split|style|summari[sz]e|test|translate|update|use|write|ändere|baue|behebe|entferne|ergänze|erstelle|füge|lies|lösche|mach|öffne|prüfe|schreib|suche|teste|ajoute|change|corrige|crée|écris|supprime|teste)e?\b/iu
/** The user asks for several things at once. It only decides whether a list is worth a word, so it may be wrong. */
export function several(text: string): boolean {
  const short = text.slice(0, 6_000).replace(/```[\s\S]*?```/g, ' ')
  if ((short.match(/^[ \t]*(?:[-+*]|\d{1,2}[.)])[ \t]+\S/gm) ?? []).length >= 3) return true
  return short.split(/[.;:,!?\n]+|\s(?:and|then|und|dann|danach|et|puis)\s/i).filter((p) => DEED.test(p.trim())).length >= 3
}
