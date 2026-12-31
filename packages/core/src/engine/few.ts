import type { Call, Extras, Turn } from './engine.ts'

/*
 * Few tools stand in front of a model on this computer, and all others go through one. Its words never change during a chat, so the engine never has to read
 * the beginning again because a tool came or went, and a small model has eight things to choose from instead of thirty.
 * Only what is sent changes. The chat, its log and the window know every tool by its own name.
 */

/** The one that brings all others. */
export const USE = 'use_tool'
type Tools = NonNullable<Extras['tools']>
const ABOUT = 'Uses one of the tools below. Give its name, and its input as it needs it. If you are not sure what it needs, leave the input out: then you are told, and call it again.'

const LATE = 'Tools of a connected service go the same way, by the name told beside a message.'

/** The first thought of what a tool says of itself, short enough for a list of thirty. */
export function brief(about: string): string {
  const first = about.split(/(?<=[a-z)])[.:;](?=\s|$)/)[0]!.replace(/\s+/g, ' ').trim()
  if (first.length <= 90) return first
  const cut = first.slice(0, 90), at = Math.max(cut.lastIndexOf(', '), cut.lastIndexOf(' '))
  return cut.slice(0, at > 40 ? at : 90).replace(/[,\s]+$/, '')
}

/** What stands in front of the model: the tools to keep, and the one for the rest. Nothing changes while hardly any would go behind it. */
export function narrow(tools: Tools, keep: ReadonlySet<string>, /** Given where services can join a chat: their tools. They go the same way and stand in no list, so one that joins changes no letter. */ late?: ReadonlySet<string>): { tools: Tools; behind: ReadonlySet<string> } {
  const back = tools.filter((t) => !keep.has(t.function.name)), listed = back.filter((t) => !late?.has(t.function.name))
  if (listed.length < 4) return { tools, behind: new Set() }
  const list = listed.map((t) => `${t.function.name}: ${brief(t.function.description)}`).join('\n')
  return {
    tools: [...tools.filter((t) => keep.has(t.function.name)), { type: 'function', function: { name: USE, description: `${ABOUT}${late ? ` ${LATE}` : ''}\n${list}`, parameters: { type: 'object', properties: { name: { type: 'string', ...(late ? {} : { enum: listed.map((t) => t.function.name) }) }, input: { type: 'object' } }, required: ['name'] } } }],
    behind: new Set(back.map((t) => t.function.name)),
  }
}

const parsed = (text: string): unknown => { try { return JSON.parse(text || '{}') as unknown } catch { return undefined } }
/** Earlier calls of a tool that stands behind the one now are shown as the model has to write them today. */
export const sent = (turns: Turn[], behind: ReadonlySet<string>): Turn[] => (!behind.size ? turns : turns.map((t) => (!t.tool_calls?.some((c) => behind.has(c.function.name)) ? t : {
  ...t, tool_calls: t.tool_calls.map((c) => (behind.has(c.function.name) ? { ...c, function: { name: USE, arguments: JSON.stringify({ name: c.function.name, input: parsed(c.function.arguments) ?? c.function.arguments }) } } : c)),
})))
/** What the model called by its own name. The input can come as an object, as a text that holds one, or beside the name. */
export function meant(calls: Call[], behind: ReadonlySet<string>): Call[] {
  return !behind.size ? calls : calls.map((c) => {
    if (c.tool !== USE) return c
    const all = parsed(c.input)
    if (!all || typeof all !== 'object') return c
    const { name, tool, input, ...beside } = all as Record<string, unknown>, called = typeof name === 'string' ? name : typeof tool === 'string' ? tool : ''
    const given = typeof input === 'string' ? parsed(input) ?? { input } : input ?? beside
    return called ? { ...c, tool: called.trim(), input: JSON.stringify(given) } : c
  })
}
