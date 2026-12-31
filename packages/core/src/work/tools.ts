import { z } from 'zod'
import { define, type Tool } from '../agent/tool.ts'
import { TASKS } from './desk.ts'

/** A model that means the right thing says it in many ways. */
function mend(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input
  const { do: what, tasks, n, ...rest } = input as Record<string, unknown>
  // Some write the list as one text, some as things with a title.
  const list = typeof tasks === 'string' ? tasks.split('\n').filter((l) => l.trim()) : Array.isArray(tasks) ? tasks.map((t: unknown) => (typeof t === 'object' && t !== null ? (t as Record<string, unknown>).title ?? (t as Record<string, unknown>).task ?? t : t)) : tasks
  const number = typeof n === 'string' && /^\s*\d+\s*$/.test(n) ? Number(n) : n
  return { ...rest, do: what ?? (list === undefined ? what : 'list'), ...(list === undefined ? {} : { tasks: list }), ...(number === undefined || number === null ? {} : { n: number }) }
}
export const WORK_TOOLS: Record<string, Tool> = {
  [TASKS]: define({
    about: 'The list of tasks the user follows your work by. When something takes three steps or more, write it first with list. After each task call done, and the next one begins. Not for small questions.',
    input: z.object({ do: z.enum(['list', 'begin', 'done']), tasks: z.array(z.string().max(2_000)).max(200).optional().describe('For list: all in order, a few words each'), n: z.number().int().optional().describe('Its number. Default: the one being done') }),
    mend, free: true, wish: () => ({}), line: (i) => (i.do === 'list' ? 'Write the list of tasks' : i.do === 'begin' ? 'Begin a task' : 'Mark a task as done'),
    run: async (i, d) => {
      if (!d.work) throw new Error('There is no list of tasks while a plan is being written. Put the steps into the plan.')
      return i.do === 'list' ? d.work.list(i.tasks ?? []) : i.do === 'begin' ? d.work.begin(i.n) : d.work.done(i.n, d.callId ?? '')
    },
  }),
}
