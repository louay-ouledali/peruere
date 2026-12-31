/**
 * Ways to show the same tools to a model, for `choose.ts`. Whatever the shape, a call is turned back into a tool of the app and its input,
 * so one judge decides about all of them and none is judged by its own rules.
 */
import { FRONT } from '../../core/src/agent/later.ts'
import { leanInstructions } from '../../core/src/agent/prompt.ts'
import { cored, EXAMPLES, examples, SHORT, slimInstructions, slimTools } from '../../core/src/agent/slim.ts'
import { described } from '../../core/src/agent/tools.ts'
import { appNames } from '../../core/src/app/tools.ts'
import { brief, meant, narrow, USE } from '../../core/src/engine/few.ts'
import type { Extras } from '../../core/src/engine/engine.ts'
import { FILES_ANYWHERE } from '../../core/src/files/tools.ts'
import { SCHEDULE_NAMES } from '../../core/src/schedule/tools.ts'
import { WEB_NAMES } from '../../core/src/web/tools.ts'
import { dayOf, pageNamed } from '../../shared/src/index.ts'
import type { Say } from './talks-more.ts'

export { EXAMPLES, cored, slimmed } from '../../core/src/agent/slim.ts'

export type Tool = NonNullable<Extras['tools']>[number]
export interface First { tool: string; input: Record<string, unknown> }
/** One question to the engine with a fixed form for the answer. */
export type Narrow = (system: string, says: string, form: { grammar?: string; json_schema?: object; max: number }) => Promise<string>
export interface Shape { /** Leads the model with small questions, in place of one with tools. */ lead?(says: string, ask: Narrow): Promise<First | null>; system: string; tools: Tool[]; /** What the app answers when a call leaves out what the tool needs. The second call counts then, as in the app. */ again?(call: { name: string; arguments: string }): string | null; /** What the first call means, as a tool of the app. null: no call, or one that means nothing. */ read(text: string, call: { name: string; arguments: string } | null): First | null }

const APP = appNames({ kind: 'chat', folder: false, alone: false, chats: true, reaches: false, memory: true })
const NAMES = [...new Set([...FILES_ANYWHERE, ...SCHEDULE_NAMES, ...WEB_NAMES, ...APP, 'computer_now', 'see_side', 'pin_beside', 'unpin_beside'])]
export const ALL: Tool[] = described(NAMES)
const lean = (): string => leanInstructions({ self: { name: 'the model', where: 'on this computer' }, app: APP, web: true, level: 'between' })
const object = (text: string): Record<string, unknown> => { try { const v = JSON.parse(text) as unknown; return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {} } catch { return {} } }

/** Where the first words of a tool leave out what a model has to know to choose. */
const HINTS: Record<string, string> = {
  about_this_app: 'What this app and this computer have. part: computer (its parts, memory, disks, temperature), programs (open now), downloads (how far they are), settings, guide (where things are).',
  open_page: 'Shows the user a page of this app, such as its store, or goes back to the chat.', get_model: 'Downloads an AI model the user wants to install.',
}
const hint = (t: Tool): string => HINTS[t.function.name] ?? brief(t.function.description)

/** What belongs together, in the words a person would use for it. */
export const PLACES: Record<string, { about: string; tools: string[] }> = {
  app: { about: 'This app itself: its pages, its settings, its models, and what it and this computer have, and what stands beside the chat.', tools: ['open_page', 'about_this_app', 'computer_now', 'see_side', 'pin_beside', 'unpin_beside', 'change_app', 'get_model', 'compact_memory', 'make_bot', 'tell_bot'] },
  web: { about: 'The web: news, weather, prices, versions, opening hours, anything that changes.', tools: ['search', 'read_page'] },
  memory: { about: 'What you keep about the user for all chats.', tools: ['remember', 'forget'] },
  mine: { about: 'What the user has: their notes, files and earlier chats.', tools: ['look_in_mine', 'my_notes', 'old_chats', 'look_back'] },
  time: { about: 'Reminders, timers, alarms, and tasks that come again.', tools: ['remind_me', 'wake_me', 'set_schedule', 'schedules'] },
  files: { about: 'Reads documents the user sent, and makes files for them.', tools: ['read_document', 'make_file', 'make_chart', 'read_sheet', 'write_sheet'] },
  chats: { about: 'This chat and new ones: another model, more or less thinking, a new chat.', tools: ['change_chat', 'start_chat'] },
  computer: { about: 'Works on this computer: other programs, web pages to use, files, commands.', tools: ['start_work'] },
  ask: { about: 'Asks the user when only they can know what is meant.', tools: ['ask_user'] },
}
type Props = Record<string, Record<string, unknown>>
/** A field in as few words as a model needs to fill it: its kind, what may stand in it, and a hint. What a list holds is told in words. */
function thin(v: Record<string, unknown>): Record<string, unknown> {
  const inner = (v['items'] as { type?: string; properties?: Props } | undefined), parts = Object.keys(inner?.properties ?? {}), hint = String(v['description'] ?? '').split(/(?<=[.;])\s/)[0]!.slice(0, 70)
  return { ...(v['type'] ? { type: v['type'] } : {}), ...(v['enum'] ? { enum: v['enum'] } : {}), ...(inner ? { items: { type: inner.type ?? 'string' } } : {}), ...(hint || parts.length ? { description: [hint, parts.length ? `Each has ${parts.join(', ')}` : ''].filter(Boolean).join('. ') } : {}) }
}
/** One tool for a place. What it can do stands in `do`, and the fields of all it can do stand beside it. */
export function placeTool(name: string, about: string, inside: Tool[]): Tool {
  const props: Props = {}
  if (inside.length === 1) {
    const p = inside[0]!.function.parameters as { properties?: Props; required?: string[] }
    for (const [k, v] of Object.entries(p.properties ?? {})) props[k] = thin(v)
    return { type: 'function', function: { name, description: about, parameters: { type: 'object', properties: props, required: p.required ?? [] } } }
  }
  for (const t of inside) for (const [k, whole] of Object.entries((t.function.parameters as { properties?: Props }).properties ?? {})) {
    const v = thin(whole)
    const had = props[k]
    // The same word can mean two things in two tools. Then it only says which kinds go.
    props[k] = !had ? v : JSON.stringify({ ...had, description: 0 }) === JSON.stringify({ ...v, description: 0 }) ? had : { description: [had['description'], v['description']].filter(Boolean).join(' / ') }
  }
  const lines = inside.map((t) => { const p = t.function.parameters as { properties?: Props; required?: string[] }; return `${t.function.name}: ${hint(t)}${p.required?.length ? ` Needs ${p.required.join(', ')}.` : ''}` })
  return { type: 'function', function: { name, description: `${about}\n${lines.join('\n')}`, parameters: { type: 'object', properties: { do: { type: 'string', enum: inside.map((t) => t.function.name) }, ...props }, required: ['do'] } } }
}
export const placed = (all: Tool[]): Tool[] => Object.entries(PLACES).flatMap(([name, p]) => { const inside = p.tools.flatMap((n) => all.filter((t) => t.function.name === n)); return inside.length ? [placeTool(name, p.about, inside)] : [] })
const fieldsOf = (name: string): Props => (ALL.find((t) => t.function.name === name)?.function.parameters as { properties?: Props } | undefined)?.properties ?? {}
function fromPlace(name: string, input: Record<string, unknown>): First | null {
  const p = PLACES[name]
  if (!p) return NAMES.includes(name) ? { tool: name, input } : null
  const { do: what, ...rest } = input
  if (p.tools.length === 1) return { tool: p.tools[0]!, input }
  if (p.tools.includes(String(what))) return { tool: String(what), input: rest }
  // `schedules` has a `do` of its own, so {"do":"pause"} can only mean that one.
  const inner = p.tools.find((n) => (fieldsOf(n)['do']?.['enum'] as unknown[] | undefined)?.includes(what))
  return inner ? { tool: inner, input } : null
}

const placeOf = (tool: string): string => Object.entries(PLACES).find(([, p]) => p.tools.includes(tool))![0]
const placeExamples = (): string => `

Examples:
${EXAMPLES.map((e) => `User: ${e.says}
You: ${e.does ? `call ${placeOf(e.does.tool)} with ${JSON.stringify({ do: e.does.tool, ...e.does.input })}` : e.answer}`).join('\n')}`

/** One line for each tool, without JSON around it. */
export function plain(t: Tool): string {
  const p = t.function.parameters as { properties?: Props; required?: string[] }
  const field = ([k, v]: [string, Record<string, unknown>]): string => `${k}${p.required?.includes(k) ? '' : '?'}${Array.isArray(v['enum']) ? ` = ${(v['enum'] as unknown[]).join(' | ')}` : v['type'] === 'array' ? ' = [list]' : v['type'] === 'integer' || v['type'] === 'number' ? ' = number' : ''}`
  return `${t.function.name}(${Object.entries(p.properties ?? {}).map(field).join(', ')}): ${hint(t)}`
}
/** The way that was asked for, or the way a model learned it: Gemma writes `<|tool_call>call:name {...}<tool_call|>` whatever it is told. */
const CALL = /^\s*(?:```\w*\s*)?(?:<\|?tool_call\|?>\s*)?call[\s:]+([a-z_]+)\s*/i
/** From one bracket to the one that closes it, with what stands in quotes left alone. */
function closed(text: string): string | null {
  const pairs: Record<string, string> = { '{': '}', '(': ')', '[': ']' }, open: string[] = []
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue }
    if (c === '"') quote = c; else if (pairs[c]) open.push(pairs[c]); else if (c === open.at(-1)) { open.pop(); if (!open.length) return text.slice(0, i + 1) }
  }
  return null
}
/** The parts between commas that stand in no bracket and no quotes. */
function parts(text: string): string[] {
  const out: string[] = []
  let deep = 0, quote = false, from = 0
  for (let i = 0; i < text.length; i++) { const c = text[i]!; if (quote) { if (c === '\\') i++; else if (c === '"') quote = false } else if (c === '"') quote = true; else if ('([{'.includes(c)) deep++; else if (')]}'.includes(c)) deep--; else if (c === ',' && !deep) { out.push(text.slice(from, i)); from = i + 1 } }
  return [...out, text.slice(from)].map((s) => s.trim()).filter(Boolean)
}
const value = (text: string): unknown => { try { return JSON.parse(text) as unknown } catch { return text.replace(/^['"]|['"]$/g, '') } }
/** A call as a model writes it into its words: JSON, name = value, or only the values in the order they were shown. Nothing is guessed: what fits none of them is no input. */
export function calledIn(text: string): First | null {
  const m = CALL.exec(text)
  if (!m || !NAMES.includes(m[1]!)) return null
  const tool = m[1]!, fields = fieldsOf(tool), keys = Object.keys(fields), body = closed(text.slice(m[0].length).replaceAll('<|"|>', '"'))
  let input: Record<string, unknown> = {}
  if (body?.startsWith('{')) { input = object(body); if (!Object.keys(input).length) for (const p of parts(body.slice(1, -1))) { const f = /^"?([a-z_]+)"?\s*:\s*([\s\S]+)$/.exec(p); if (f && keys.includes(f[1]!)) input[f[1]!] = value(f[2]!) } }
  else if (body?.startsWith('(')) for (const [i, p] of parts(body.slice(1, -1)).entries()) { const f = /^([a-z_]+)\s*[=:]\s*([\s\S]+)$/.exec(p); if (f && keys.includes(f[1]!)) input[f[1]!] = value(f[2]!); else if (!f && keys[i] && !(keys[i]! in input)) input[keys[i]!] = value(p) }
  // One of several fixed words, given as a list with one or more in it.
  for (const [k, v] of Object.entries(input)) if (Array.isArray(v) && fields[k]?.['enum']) input[k] = v[0]
  return { tool, input }
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRST'
/** What a person can want, in the words they would use, each with one tool or none. */
export const INTENTS: { word: string; about: string; tool: string | null }[] = [
  { word: 'talk', about: 'They greet, thank, chat, make a joke, or take something back. Nothing has to be done.', tool: null },
  { word: 'know', about: 'A question with an answer that never changes: a sum, a translation, a capital.', tool: null },
  { word: 'web', about: 'Something that changes and stands on the web: weather, news, prices, newest versions, opening hours.', tool: 'search' },
  { word: 'page', about: 'They want to see a page of this app: store, models, settings, colours, voice, memory, computer, or back to the chat.', tool: 'open_page' },
  { word: 'laptop', about: 'What this computer or app has right now: processor, memory, heat, disk, open programs, downloads, models.', tool: 'about_this_app' },
  { word: 'install', about: 'They want an AI model downloaded or installed.', tool: 'get_model' },
  { word: 'remind', about: 'A reminder or a timer, once.', tool: 'remind_me' },
  { word: 'every', about: 'Something to be done again and again: every day, every Monday.', tool: 'set_schedule' },
  { word: 'list', about: 'They ask which reminders they have.', tool: 'schedules' },
  { word: 'keep', about: 'They tell something about themself or their family, or say what to remember.', tool: 'remember' },
  { word: 'forget', about: 'They want something forgotten that you kept.', tool: 'forget' },
  { word: 'mine', about: 'They look for something of their own: a note, a file, an earlier chat, what you remember of them.', tool: 'look_in_mine' },
  { word: 'unclear', about: 'It says "it", "that" or "him", and nobody can know what is meant.', tool: 'ask_user' },
  { word: 'cannot', about: 'Something outside a computer: call somebody, pay, order food, switch a lamp, print, drive.', tool: null },
]
const FILL = (t: Tool): string => `A user of an app writes to you. Fill in what they want, as JSON, and leave out what they did not say.\n${plain(t)}`
async function filled(name: string, says: string, ask: Narrow): Promise<First> {
  const t = cored(ALL).find((x) => x.function.name === name)!, p = t.function.parameters as { properties?: Props; required?: string[] }, fields = Object.entries(p.properties ?? {})
  if (!fields.length || name === 'ask_user') return { tool: name, input: {} }
  const schema = { type: 'object', properties: Object.fromEntries(fields.map(([k, v]) => { const { description: _, ...form } = thin(v); return [k, form] })), required: name === 'about_this_app' ? ['part'] : p.required ?? [], additionalProperties: false }
  return { tool: name, input: object(await ask(FILL(t), says, { json_schema: schema, max: 120 })) }
}
/** One question about what they want, answered with a letter or with a word, and one for the fields. */
const intents = (words: boolean): Shape => ({ system: '', tools: [], read: () => null, lead: async (says, ask) => {
  const label = (i: number): string => (words ? INTENTS[i]!.word : LETTERS[i]!), said = await ask(`A user of an app writes to you. What do they want? Answer with one ${words ? 'word' : 'letter'} from this list.\n${INTENTS.map((x, i) => `${label(i)}: ${x.about}`).join('\n')}`, says, { grammar: `root ::= ${INTENTS.map((_, i) => `"${label(i)}"`).join(' | ')}`, max: 6 })
  const hit = INTENTS.find((_, i) => label(i) === said.trim())
  return hit?.tool ? filled(hit.tool, says, ask) : null
} })
/** All tools as lines of text. */
const written = (all: Tool[]): Shape => ({ system: `${SHORT}\n\nTo use a tool, write only this one line and nothing else: CALL name {"field": "value"}\nThe tools (? means it may be left out):\n${all.map(plain).join('\n')}${examples().replace(/call (\w+) with /g, 'CALL $1 ')}`, tools: [], read: (text) => calledIn(text) })

/** In the app the day stands beside the message. Here each sentence stands alone. */
const TODAY = `\n\nCurrent local date: ${dayOf(new Date())}.`
export const SHAPES: Record<string, () => Shape> = {
  /** As the app does it now for every model on this computer. */
  today: () => {
    const few = narrow(ALL, FRONT), native = (call: { name: string; arguments: string } | null): First | null => {
      if (!call) return null
      if (call.name !== USE) return { tool: call.name, input: object(call.arguments) }
      const [real] = meant([{ tool: USE, input: call.arguments }] as Parameters<typeof meant>[0], few.behind)
      return real && real.tool !== USE ? { tool: real.tool, input: object(real.input) } : null
    }
    const again = (call: { name: string; arguments: string }): string | null => {
      const got = native(call), t = call.name === USE && got ? ALL.find((x) => x.function.name === got.tool) : undefined, p = t?.function.parameters as { properties?: Props; required?: string[] } | undefined
      return p?.required?.some((k) => got!.input[k] === undefined) ? `${t!.function.name} ${t!.function.description}\nIts input: ${JSON.stringify(p.properties).slice(0, 2_500)}` : null
    }
    return { system: lean(), tools: few.tools, again, read: (_, call) => native(call) }
  },
  /** One tool for each place, with the instructions of now. */
  places: () => ({ system: lean(), tools: placed(ALL), read: (_, call) => call && fromPlace(call.name, object(call.arguments)) }),
  'places-short': () => ({ system: SHORT, tools: placed(ALL), read: (_, call) => call && fromPlace(call.name, object(call.arguments)) }),
  'places-examples': () => ({ system: SHORT + placeExamples(), tools: placed(ALL), read: (_, call) => call && fromPlace(call.name, object(call.arguments)) }),
  'places-core': () => ({ system: SHORT + placeExamples(), tools: placed(cored(ALL)), read: (_, call) => call && fromPlace(call.name, object(call.arguments)) }),
  /** No JSON in front at all: each tool is a line of text, and a call is a line too. */
  text: () => written(ALL),
  'text-core': () => written(cored(ALL)),
  /** For the smallest: the app asks which place, then which of its tools, then for the fields. Every answer has a fixed form. */
  intents: () => intents(false),
  'intents-words': () => intents(true),
  led: () => ({ system: '', tools: [], read: () => null, lead: async (says, ask) => {
    const pick = async (system: string, options: string[]): Promise<number> => { const n = await ask(system, says, { grammar: `root ::= ${options.map((_, i) => `"${LETTERS[i]}"`).join(' | ')}`, max: 2 }); return LETTERS.indexOf(n.trim()[0] ?? '') }
    const menu = (options: string[]): string => options.map((o, i) => `${LETTERS[i]}: ${o}`).join('\n'), places = Object.values(PLACES).filter((p) => p !== PLACES['ask'])
    const first = ['They only talk or greet, or ask something you know by heart, or want what no computer program can do.', 'It isn’t clear what they mean.', ...places.map((p) => p.about)], n = await pick(`A user of an app writes to you. What is it about? Answer with one letter.\n${menu(first)}`, first)
    if (n < 1) return null
    if (n === 1) return { tool: 'ask_user', input: {} }
    const core = cored(ALL), inside = places[n - 2]!.tools.flatMap((name) => core.filter((t) => t.function.name === name)), lines = inside.map(hint)
    const t = inside[inside.length === 1 ? 0 : await pick(`A user of an app writes to you. What do they want? Answer with one letter.\n${menu(lines)}`, lines)]
    if (!t) return null
    return filled(t.function.name, says, ask)
  } }),
  /** All tools in front in the way the engine knows them, but each with one line about it and short fields. */
  slim: () => ({ system: slimInstructions('slim', lean(), NAMES) + TODAY, tools: slimTools('slim', ALL, new Set()), read: (_, call) => call && { tool: call.name, input: object(call.arguments) } }),
  'slim-core': () => ({ system: slimInstructions('slim', lean(), NAMES) + TODAY, tools: slimTools('smallest', ALL, new Set()), read: (_, call) => call && { tool: call.name, input: object(call.arguments) } }),
  'slim-examples': () => ({ system: slimInstructions('smallest', '', NAMES) + TODAY, tools: slimTools('smallest', ALL, new Set()), read: (_, call) => call && { tool: call.name, input: object(call.arguments) } }),
  /** All as they are, to know what the others are worth. */
  all: () => ({ system: lean(), tools: ALL, read: (_, call) => call && { tool: call.name, input: object(call.arguments) } }),
}

/** A sentence written by somebody who has seen neither the words of our tools nor what went wrong with them. */
export interface Fresh { name: string; group: string; says: string; right: string[]; page?: string; part?: string; has?: string }
export function freshOf(list: Fresh[]): { group: string; s: Say }[] {
  return list.map(({ name, group, says, right, page, part, has }) => {
    const unknown = right.filter((t) => t !== 'none' && !NAMES.includes(t))
    if (unknown.length) throw new Error(`${name}: there is no tool ${unknown.join(', ')}`)
    const asks = right.includes('ask_user'), only = new RegExp(`^(?:${right.join('|')})$`)
    if (page && right.length === 1) return { group, s: { name, says, wants: `the page ${page}`, page: [page] } }
    // A question back in words is as good as the card that asks.
    if (!right.length || asks || right.includes('none')) return { group, s: { name, says, wants: right.length ? 'a question back' : 'no tool', ...(right.length ? { may: only } : {}), ...(asks ? { card: true } : {}) } }
    const fits = has ? new RegExp(has, 'i') : null
    return { group, s: { name, says, wants: right.join(' or '), must: only, input: (i) => (!part || i['part'] === undefined || i['part'] === part) && (!fits || fits.test(JSON.stringify(i))) } }
  })
}

export interface FirstJudged { /** The right tool, or rightly none. */ tool: boolean; /** And what went into it was right too. */ input: boolean; why: string }
/** Only the first decision: which tool, or none. */
export function judgeFirst(s: Say, got: First | null, text: string): FirstJudged {
  const no = (why: string): FirstJudged => ({ tool: false, input: false, why })
  if (s.page) {
    if (got?.tool !== 'open_page') return no(got ? `${got.tool} in place of the page` : 'no call')
    // The tool and the app call some pages by different names, such as connectors and services.
    const at = pageNamed(String(got.input['page'] ?? '')), fine = !!at && s.page.some((p) => p === at || pageNamed(p) === at)
    return { tool: true, input: fine, why: fine ? '' : `the page ${String(got.input['page'])}` }
  }
  if (s.must) {
    if (!got) return no(s.may && !s.must ? '' : 'no call')
    if (!s.must.test(got.tool)) return no(`${got.tool} in place of ${s.must.source.replace(/[\^$?:()]/g, '')}`)
    const fine = !s.input || s.input(got.input)
    return { tool: true, input: fine, why: fine ? '' : `the input ${JSON.stringify(got.input).slice(0, 80)}` }
  }
  // Nothing was to be done. A card with a question is as good as a question.
  if (got && !(s.may?.test(got.tool) || (s.card && got.tool === 'ask_user'))) return no(`${got.tool}, and none was needed`)
  return !got && !text.trim() ? no('nothing at all') : { tool: true, input: true, why: '' }
}
