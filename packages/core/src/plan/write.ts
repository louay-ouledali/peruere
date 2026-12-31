import type { PlanTask } from '@app/shared'
import { readTasks } from './read.ts'

const TASK = /^((?:\s|>)*(?:[-+*]|\d{1,9}[.)])\s+\[)([ xX])(?=\](?:\s|$))/

/** Changes the box of one task and nothing else in the file, not even the ends of its lines. `line` counts from 1. */
export function tick(text: string, line: number, done: boolean): string {
  let at = 0
  for (let n = 1; n < line; n++) { const next = text.indexOf('\n', at); if (next < 0) throw new Error('This line is no longer there.'); at = next + 1 }
  const end = text.indexOf('\n', at), m = TASK.exec(text.slice(at, end < 0 ? text.length : end))
  if (!m) throw new Error('There is no task in this line.')
  const box = at + m[1]!.length
  if ((text[box] !== ' ') === done) return text
  return text.slice(0, box) + (done ? 'x' : ' ') + text.slice(box + 1)
}

/** A field for text knows only one kind of line end. Lines that were not touched get back the one they had, new ones the usual one of the file. */
export function keepEnds(old: string, now: string): string {
  const cut = (t: string): string[] => t.split(/(?<=\n)/), bare = (l: string): string => l.replace(/\r?\n$/, '')
  const a = cut(old), b = cut(now), usual = a.filter((l) => l.endsWith('\r\n')).length * 2 > a.filter((l) => l.endsWith('\n')).length ? '\r\n' : '\n'
  let from = 0, back = 0
  const same = (x: string, y: string): boolean => bare(x) === bare(y) && x.endsWith('\n') === y.endsWith('\n')
  while (from < a.length && from < b.length && same(a[from]!, b[from]!)) from++
  while (back < a.length - from && back < b.length - from && same(a[a.length - 1 - back]!, b[b.length - 1 - back]!)) back++
  return [...a.slice(0, from), ...b.slice(from, b.length - back).map((l) => (l.endsWith('\n') ? bare(l) + usual : l)), ...a.slice(a.length - back)].join('')
}

const NAMES = { check: 'Check', who: 'Who', files: 'Files', after: 'After' } as const
/** Writes one named line into a task: over the one that is there, or as the last one of the task. All other lines stay as they are. */
export function setField(text: string, task: Pick<PlanTask, 'line' | 'end' | 'at'>, field: keyof typeof NAMES, value: string): string {
  const said = value.replace(/\s*[\r\n]+\s*/g, ' ').trim(), lines = text.split(/(?<=\n)/), at = task.at[field], end = (l: string): string => /\r?\n$/.exec(l)?.[0] ?? ''
  if (at !== undefined) {
    const l = lines[at - 1]!, m = /^(.*?:(?:\*\*|__|_|\*)?)[ \t]*(.*?)(\r?\n)?$/.exec(l)
    // Its value stands below, as a list or as code. That is more than one line.
    if (!m?.[2]) throw new Error('This line can only be changed by hand.')
    lines[at - 1] = `${m[1]} ${said}${m[3] ?? ''}`
    return lines.join('')
  }
  const first = lines[task.line - 1]!, item = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)/.exec(first), last = lines[task.end - 1]!, usual = end(first) || end(last) || (/\r\n/.test(text) ? '\r\n' : '\n')
  const fresh = item ? `${item[1]}${' '.repeat(item[2]!.length + Math.min(4, item[3]!.length))}- ${NAMES[field]}: ${said}` : `${usual}${NAMES[field]}: ${said}`
  if (end(last)) lines.splice(task.end, 0, fresh + usual)
  else lines[task.end - 1] = `${last}${usual}${fresh}`
  return lines.join('')
}

const oneLine = (t: string): string => t.replace(/\s+/g, ' ').trim()
const usualEnd = (text: string): string => (/\r\n/.test(text) ? '\r\n' : '\n')
/** The lines, each with an end. The second value says that the last one had none. */
function wholeLines(text: string): [string[], boolean] { const lines = text.split(/(?<=\n)/), last = lines.at(-1) ?? '', bare = !!last && !last.endsWith('\n'); if (bare) lines[lines.length - 1] = last + usualEnd(text); return [lines, bare] }
const joined = (lines: string[], bare: boolean): string => { const t = lines.join(''); return bare ? t.replace(/\r?\n$/, '') : t }
/** Whether the file still says the same about everything else. Tasks can name each other, and a change of one must not change another without a word. */
function still(text: string, want: { title: string; after: number[]; done: boolean }[]): string {
  const now = readTasks(text).tasks
  if (now.length !== want.length || now.some((t, i) => t.title !== want[i]!.title || t.done !== want[i]!.done || t.after.join() !== want[i]!.after.join())) throw new Error('This would change more than this one task. Change it in the plan itself.')
  return text
}
/** One more task with a box, behind the last one. */
export function addTask(text: string, title: string): string {
  const { tasks } = readTasks(text), last = tasks.at(-1), said = oneLine(title), [lines, bare] = wholeLines(text)
  const m = last?.box ? /^((?:\s|>)*)(?:([-+*])|(\d{1,9})([.)]))(\s+)\[/.exec(lines[last.line - 1]!) : null
  if (!said || !last || !m) throw new Error('A task can only be added here when the tasks of the plan have boxes. Write it into the plan itself.')
  lines.splice(last.end, 0, `${m[1]}${m[2] ?? `${Number(m[3]) + 1}${m[4]}`}${m[5]}[ ] ${said}${usualEnd(text)}`)
  const out = joined(lines, bare), now = readTasks(out).tasks.at(-1)
  return still(out, [...tasks, { title: now?.title ?? '', after: [], done: false }])
}
/** Other words for one task. Its box and what stands below it stay. */
export function renameTask(text: string, n: number, title: string): string {
  const { tasks } = readTasks(text), task = tasks[n - 1], said = oneLine(title), lines = text.split(/(?<=\n)/)
  const m = task && /^((?:\s|>)*(?:[-+*]|\d{1,9}[.)])\s+\[[ xX]\][ \t]*)[^\r\n]*(\r?\n)?$/.exec(lines[task.line - 1]!)
  if (!said || !m) throw new Error('This line can only be changed in the plan itself.')
  lines[task.line - 1] = `${m[1]!.endsWith(']') ? `${m[1]} ` : m[1]}${said}${m[2] ?? ''}`
  const out = lines.join(''), now = readTasks(out).tasks[n - 1]
  return still(out, tasks.map((t, i) => (i === n - 1 ? { ...t, title: now?.title ?? '' } : t)))
}
/** Puts a task with all that belongs to it to another place among the tasks, from 1. */
export function moveTask(text: string, n: number, to: number): string {
  const { tasks } = readTasks(text), task = tasks[n - 1], target = tasks[to - 1]
  if (!task || !target) throw new Error('This task is no longer there.')
  if (n === to) return text
  // Numbers behind "After" point to places, so they would mean other tasks.
  if (tasks.some((t) => t.after.length)) throw new Error('Tasks of this plan name each other, so their order can only be changed in the plan itself.')
  const [lines, bare] = wholeLines(text), block = lines.slice(task.line - 1, task.end), at = to < n ? target.line - 1 : target.end
  const out = joined(at < task.line ? [...lines.slice(0, at), ...block, ...lines.slice(at, task.line - 1), ...lines.slice(task.end)] : [...lines.slice(0, task.line - 1), ...lines.slice(task.end, at), ...block, ...lines.slice(at)], bare)
  const order = tasks.filter((t) => t !== task)
  order.splice(to - 1, 0, task)
  return still(out, order)
}
