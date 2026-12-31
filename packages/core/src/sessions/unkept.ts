import { forUnkept } from '../util/unkept.ts'

/** What a chat that isn't kept says to everything else. */
export const ONLY_WORDS = 'This chat isn\'t kept, so that doesn\'t work here.'

type Input = Record<string, unknown>
const always = (): boolean => true, only = (...names: string[]) => (i: Input): boolean => Object.entries(i).every(([k, v]) => v === undefined || names.includes(k))
/**
 * All that may be asked about a chat that isn't kept. What isn't named here is refused, so a request added later can't write anything of it by accident.
 * Before a line is added: does it, or anything it calls, put words on the disk?
 */
const MAY: Record<string, (input: Input) => boolean> = {
  'sessions.messages': always, 'sessions.context': always, 'sessions.delete': always, 'sessions.return': always, 'sessions.shorten': always,
  'sessions.update': only('id', 'title', 'modelId', 'effort', 'contextTokens', 'web', 'auto', 'pair'),
  'sessions.rewind': (i) => i.files !== 'undo',
  'chat.send': (i) => !(i.files as unknown[] | undefined)?.length && !i.until, 'chat.edit': (i) => !(i.files as unknown[] | undefined)?.length,
  'chat.stop': always, 'chat.again': always, 'chat.pick': always, 'auto.choose': always,
  // "Always" would be written down as a rule.
  'tools.answer': (i) => i.decision !== 'always' && !i.schedule && !i.research && !i.command && !i.hand,
  // The window asks these by itself for every chat. They only read.
  'more.get': always, 'both.get': always, 'both.offer': always, 'tries.get': always, 'work.get': always, 'made.list': always, 'made.get': always, 'runs.list': always, 'pair.spent': always, 'copy.get': always, 'changes.list': always,
}

/** The ids that a request names, wherever they stand on its first level. */
export function named(input: unknown): string[] {
  if (typeof input !== 'object' || input === null) return []
  return Object.values(input).flatMap((v) => (Array.isArray(v) ? v : [v])).filter((v): v is string => typeof v === 'string' && v.length <= 100)
}

/** The same news without anything of such a chat, for whoever may not know of it. null: there is nothing left to tell. */
export function without(topic: string, data: unknown, is: (id: string) => boolean): { data: unknown } | null {
  if (topic === 'sessions' && Array.isArray(data)) return { data: data.filter((s: { id: string }) => !is(s.id)) }
  return named(data).some(is) ? null : { data }
}

/** Puts this in front of every request. `is`: whether this is the id of a chat that isn't kept. */
export function guarded<T extends object>(handlers: T, is: (id: string) => boolean): T {
  return Object.fromEntries(Object.entries(handlers).map(([method, run]: [string, (input: unknown) => unknown]) => [method, (input: unknown): unknown => {
    if (!named(input).some(is)) return run(input)
    if (!MAY[method]?.(input as Input)) throw new Error(ONLY_WORDS)
    return forUnkept(() => run(input))
  }])) as T
}
