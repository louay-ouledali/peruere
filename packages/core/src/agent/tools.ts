import { briefly } from '../project/failed.ts'
import { LIVE_TOOLS } from '../app/live.ts'
import { SEEN_TOOLS } from '../bots/seen-tool.ts'
import { BESIDE_TOOLS } from '../app/beside.ts'
import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { z } from 'zod'
import type { Extras } from '../engine/engine.ts'
import { CONTROL_TOOLS } from '../control/tools.ts'
import { mark } from '../files/tell.ts'
import { cellsText, isNotebook, NOTEBOOK_HELP, notebookText, readNotebook, wholeNotebook, writeNotebook } from '../files/notebook.ts'
import { FILE_TOOLS } from '../files/tools.ts'
import { CODE_TOOLS } from './code.ts'
import { list, notText, open, replaceAll, save, search, show, uncounted } from './files.ts'
import { run, shorten } from './run.ts'
import { define, type Tool } from './tool.ts'
import { IN_TERMINAL } from '../terminal/runs.ts'
import { TEAM_TOOLS } from '../team/tools.ts'
import { RUN_TOOLS, SCHEDULE_TOOLS } from '../schedule/tools.ts'
import { RESEARCH_TOOLS } from '../research/tools.ts'
import { SERVICE_TOOLS } from '../connect/tools.ts'
import { GITHUB_TOOLS } from '../github/tools.ts'
import { current, WEB_TOOLS } from '../web/tools.ts'
import { MIX_TOOLS } from '../mix/tools.ts'
import { APP_TOOLS } from '../app/tools.ts'
import { WORK_TOOLS } from '../work/tools.ts'
import { FRONT } from './later.ts'

export type { Doing, Tool } from './tool.ts'
export const sum = (text: string): string => createHash('sha256').update(text).digest('hex')
const file = z.string().min(1).max(2_000).describe('From the working folder')

/** Commands for signing in. They always ask something, so they go to the terminal beside the chat. */
const SIGNS_IN = /^\s*(?:npx\s+)?(?:gh\s+auth\s+(?:login|refresh)|(?:firebase|wrangler|vercel|netlify|npm|docker|az|heroku|supabase|railway)\s+login|gcloud\s+auth\s+login)\b(?![^\n]*(?:--with-token|--password-stdin))/i
/**
 * Some models put all changes into one list, or leave the first one empty and put the real ones into `more`. The first becomes the change itself,
 * the others go behind it. The same change given twice is meant once: small models repeat the first one in the list, and then nothing was changed at all.
 */
function asOne(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input
  const { edits, changes, ...rest } = input as Record<string, unknown>, given = edits ?? changes
  let list: unknown = given ?? rest.more
  if (typeof list === 'string') try { list = JSON.parse(list) } catch { return input }
  if (!Array.isArray(list)) return input
  type Change = { old_text?: unknown; new_text?: unknown; all?: unknown } | null
  const own = typeof rest.old_text === 'string' && (rest.old_text || rest.new_text) ? [{ old_text: rest.old_text, new_text: rest.new_text }] : []
  const all = [...own, ...list, ...(given !== undefined && Array.isArray(rest.more) ? rest.more : [])] as Change[], seen = new Set<string>()
  const [first, ...more] = all.filter((c) => { const key = JSON.stringify([c?.old_text, c?.new_text]); return !seen.has(key) && !!seen.add(key) })
  if (!first) return input
  const { more: _, ...alone } = rest
  return { ...alone, old_text: first.old_text, new_text: first.new_text, ...(first.all === undefined ? {} : { all: first.all }), ...(more.length ? { more } : {}) }
}
export const TOOLS: Record<string, Tool> = {
  list_files: define({
    about: 'Shows what is in a folder, or finds files by name with a pattern such as **/*.ts.',
    input: z.object({ path: file.optional(), pattern: z.string().max(500).optional().describe('Find files by name, for example **/*.test.ts') }),
    wish: (i) => ({ path: i.path ?? '.' }), line: (i, name) => { const at = name(i.path ?? '.'); return i.pattern ? `Look for files named ${i.pattern}${at === '.' ? '' : ` in ${at}`}` : `Look through ${at === '.' ? 'the folder' : at}` },
    run: async (i, d) => {
      const here = d.place.look('.').full, at = d.place.look(i.path ?? '.').full
      // Often it is the name of the folder it already stands in.
      const files = await list(at, i.pattern).catch(async (e: unknown) => { if (at === here || !(e instanceof Error) || !/not found/.test(e.message)) throw e; throw new Error(`${e.message} Paths begin in the working folder, and you are in it. It has:\n${(await list(here)).slice(0, 1_500)}`) }), map = !i.pattern && at === d.place.look('.').full ? d.overview?.() : ''
      return map ? `${files}\n\n${map}` : files
    },
  }),
  search_files: define({
    about: 'Finds text in the files of the project, with line numbers. The pattern is a regular expression, upper and lower case are the same.',
    input: z.object({ pattern: z.string().min(1).max(2_000), path: file.optional().describe('Where. Default: everywhere'), files: z.string().max(500).optional().describe('Such as *.ts') }),
    wish: (i) => ({ path: i.path ?? '.' }), line: (i, name) => { const at = name(i.path ?? '.'); return `Search for ${i.pattern}${at === '.' ? '' : ` in ${at}`}` },
    run: (i, d) => search(d.place.look(i.path ?? '.').full, i.pattern, i.files, d.signal),
  }),
  read_file: define({
    about: 'Reads a file of any kind: code and text with line numbers, PDF, Word, Excel, PowerPoint, pictures, and files the user sent, by name. Long ones come in parts.',
    input: z.object({ path: file, from: z.number().int().min(1).optional().describe('First line, or for documents the first part or page. Default 1'), lines: z.number().int().min(1).max(2_000).optional().describe('Default 400'), find: z.string().max(300).optional().describe('Words to look for, in documents') }),
    wish: (i) => ({ path: i.path }), line: (i, name) => `Read ${name(i.path)}`,
    run: async (i, d) => {
      const s = d.place.look(i.path), there = existsSync(s.full), sent = d.files?.sent(i.path) ?? null, from = i.from ?? 1, words = i.find?.trim() || undefined
      if (!there && sent) return d.files!.read(i.path, from, words, d)
      const also = sent && !i.path.includes('/') ? `\n(This is the one in the folder. The user also sent a file with this name: read that one as ${mark(sent)}.)` : ''
      if (there && d.files && !statSync(s.full).isDirectory() && notText(s.full)) return (await d.files.outside(s.full, from, words, d)) + also
      const f = open(s.full), nb = isNotebook(s.full) ? readNotebook(f.text) : null; d.seen.set(s.full, sum(f.text)); return (nb ? `${show(notebookText(nb), i.from, i.lines, d.max)}\n[${NOTEBOOK_HELP}]` : show(f.text, i.from, i.lines, d.max)) + also
    },
  }),
  edit_file: define({
    about: 'Replaces a piece of text in a file. Copy old_text exactly, without line numbers, and long enough to occur only once. Several changes in one file go together: put the others into more, and all are made or none.',
    input: z.object({ path: file, old_text: z.string(), new_text: z.string(), all: z.boolean().optional().describe('Every place'), more: z.array(z.object({ old_text: z.string(), new_text: z.string() })).max(50).optional() }),
    mend: asOne, wish: (i) => ({ path: i.path }), line: (i, name) => `Change ${name(i.path)}`,
    run: async (i, d) => {
      const s = d.place.look(i.path)
      const f = open(s.full)
      const known = d.seen.get(s.full) === sum(f.text)
      const all = [{ old_text: i.old_text, new_text: i.new_text, all: i.all }, ...(i.more ?? [])], nb = isNotebook(s.full) ? readNotebook(f.text) : null
      // Spaces mean something in most languages of notebooks.
      const r = nb ? replaceAll(cellsText(nb), all, `${s.full}.py`) : replaceAll(f.text, all, s.full), next = nb ? writeNotebook(nb, r.text) : r.text
      save(s.full, { ...f, text: next })
      if (known) d.seen.set(s.full, sum(next))
      const spaces = r.done.some((x) => x.fitted) ? ' The spaces in old_text differed from the file, so those of the file were taken.' : ''
      if (all.length === 1 && r.done[0]!.count > 1) return `Changed ${r.done[0]!.count} places.`
      const read = nb ? notebookText(readNotebook(next)!) : r.text, now = read.replace(/\r\n/g, '\n')
      /** Where each change stands in the file as it is now. */
      const views = all.flatMap((c, n) => {
        const x = r.done[n]!, fresh = (x.fresh ?? c.new_text).replace(/\r\n/g, '\n')
        // Later changes may have moved it, so a fitted one is looked up by its first words.
        const at = x.count > 1 || !fresh.trim() ? -1 : x.fitted && all.length === 1 ? now.split('\n').slice(0, x.line! - 1).join('\n').length + (x.line! > 1 ? 1 : 0) : now.indexOf(x.fitted ? fresh.trim().split('\n', 1)[0]!.trim() : fresh)
        if (at < 0) return []
        const line = now.slice(0, at).split('\n').length
        return [show(read, Math.max(1, line - 2), Math.min(24, (x.lines ?? fresh.split('\n').length) + 4), Math.max(400, Math.floor(1_500 / all.length)))]
      })
      return `${all.length > 1 ? `Changed, all ${all.length} together.` : 'Changed.'}${spaces}${views.length ? ` It now reads:\n${views.join('\n...\n')}` : ''}`
    },
  }),
  write_file: define({
    about: 'Creates or replaces a whole file in the working folder ("make a file named x"). For a part of a file use edit_file.',
    input: z.object({ path: file, text: z.string().describe('The complete content') }),
    wish: (i) => ({ path: i.path }), line: (i, name) => `Write ${name(i.path)}`,
    run: async (i, d) => {
      const s = d.place.look(i.path)
      const there = existsSync(s.full)
      if (there && statSync(s.full).isDirectory()) throw new Error('This is a folder.')
      const old = there ? open(s.full) : null
      if (old?.text && d.seen.get(s.full) !== sum(old.text)) throw new Error('This file already exists and you haven\'t read it as it is now. Read it first, then change it with edit_file or replace it.')
      const given = old ? uncounted(i.text, old.text) : i.text, text = isNotebook(s.full) ? wholeNotebook(i.text, old && readNotebook(old.text)) : old && /\r\n/.test(old.text) ? given.replace(/\r?\n/g, '\r\n') : given
      save(s.full, { text, encoding: old?.encoding ?? 'utf8' })
      d.seen.set(s.full, sum(text))
      const lines = i.text.split('\n').length
      return `${there ? 'Replaced' : 'Created'} ${s.shown}, ${lines} ${lines === 1 ? 'line' : 'lines'}.`
    },
  }),
  run_command: define({
    about: 'Runs a command and gives back what it prints. A cd is kept for the next command, settings are not, so set variables in the same command. Files of the other tools always start at the working folder. Nobody answers its questions, so use options such as --yes.',
    input: z.object({ command: z.string().min(1).max(20_000), seconds: z.number().int().min(1).max(600).optional().describe('Time limit. Default 120'), whole: z.boolean().optional().describe('All that this command printed last, without running it'), how: z.enum(['asks', 'stays']).optional().describe('asks: only the user can answer it, such as a sign-in, and does so in the terminal beside the chat. stays: a server, it goes on running') }),
    wish: (i) => ({ command: i.command }), line: (i) => `Run ${i.command}`,
    run: async (i, d) => {
      // What the command printed the last time, all of it.
      if (i.whole) { const had = printed.get(d.seen)?.get(i.command); if (had !== undefined) return shorten(had, d.max) }
      const from = d.from ?? d.place.root, how = IN_TERMINAL && d.runs && d.callId ? i.how ?? (SIGNS_IN.test(i.command) ? 'asks' as const : undefined) : undefined
      if (how) {
        const begin = { id: d.callId!, command: i.command, from, folder: d.place.look(from).shown, shell: d.shell, signal: d.signal, seconds: i.seconds ?? 300, ...(d.signedOut ? { signedOut: true } : {}) }
        if (how === 'stays') {
          const s = await d.runs!.stay(begin), said = shorten(s.output, d.max) || '(It printed nothing yet.)'
          d.ended?.(from)
          if (d.signal.aborted) return `${said}\n[The user stopped this command.]`
          if (s.ended) throw new Error(`${said}\n[It did not go on running. It ended${s.code === null ? '' : ` with code ${s.code}`}.]`)
          return `${said}\n[It goes on running as ${s.name}. Read on or stop it with servers.]`
        }
        const r = await d.runs!.ask(begin), said = shorten(r.output, d.max) || '(It printed nothing.)'
        d.ended?.(r.folder ?? null)
        if (r.ended === 'user') return `${said}\n[The user stopped this command.]`
        if (r.ended === 'time') throw new Error(`${said}\n[Stopped after ${begin.seconds} seconds.${r.question ? ` It waited for the user to answer: ${shorten(r.question, 300)}` : ''}]`)
        if (r.code) throw new Error(`${said}\n[It ended with code ${r.code}.]`)
        return r.answered ? `${said}\n[The user answered it in the terminal.]` : said
      }
      const seconds = i.seconds ?? 120
      const r = await run(i.command, from, { seconds, follow: !!d.ended, signal: d.signal, onOutput: d.say, shell: d.shell, ...(d.strict ? { strict: true } : {}), ...(d.signedOut ? { signedOut: true } : {}) })
      d.ended?.(r.folder ?? null)
      const kept = printed.get(d.seen) ?? new Map<string, string>()
      printed.set(d.seen, kept); kept.set(i.command, r.output)
      const out = briefly(i.command, r.output) ?? (shorten(r.output, d.max) || '(It printed nothing.)')
      if (r.ended === 'user') return `${out}\n[The user stopped this command.]`
      if (r.ended === 'time') throw new Error(`${out}\n[Stopped after ${seconds} seconds. If it was meant to go on, such as a server, make the same call again with "how": "stays". Then it runs on, and servers reads what it prints. If it waits for an answer of the user, use "how": "asks".]`)
      if (r.code) throw new Error(`${out}\n[It ended with code ${r.code}.]`)
      return out
    },
  }),
  servers: define({
    about: 'Reads what a server you started with run_command has printed since, or stops it.',
    input: z.object({ do: z.enum(['read', 'stop']), name: z.string().max(40).optional().describe('Such as server-1. Not needed for a single one') }),
    free: true, wish: () => ({}), line: (i) => `${i.do === 'stop' ? 'Stop' : 'Read'} ${i.name ?? 'the server'}`,
    run: async (i, d) => { if (!d.runs) throw new Error('No server of this chat is running.'); return shorten(i.do === 'stop' ? await d.runs.stop(i.name) : d.runs.read(i.name), d.max) },
  }),
  ask_helper: define({
    about: 'Gives a question about the project to a helper that only reads and gives back its answer. For what would take reading many files.',
    input: z.object({ task: z.string().min(1).max(8_000).describe('With all it needs to know'), difficulty: z.enum(['easy', 'hard']).optional().describe('Default easy') }),
    wish: () => ({}), line: (i) => `Ask a helper: ${i.task.split('\n', 1)[0]!.slice(0, 160)}`,
    run: async (i, d) => shorten(await d.help(i.task, i.difficulty === 'hard', d.say), d.max),
  }),
}
export const LOOKING = ['list_files', 'search_files', 'read_file']
const ALL: Record<string, Tool> = { ...TOOLS, ...SEEN_TOOLS, ...CONTROL_TOOLS, ...FILE_TOOLS, ...TEAM_TOOLS, ...SCHEDULE_TOOLS, ...RUN_TOOLS, ...WEB_TOOLS, ...GITHUB_TOOLS, ...SERVICE_TOOLS, ...RESEARCH_TOOLS, ...MIX_TOOLS, ...APP_TOOLS, ...BESIDE_TOOLS, ...LIVE_TOOLS, ...WORK_TOOLS, ...CODE_TOOLS }
export const toolNames = (): string[] => Object.keys(ALL)
export const toolSource = (name: string): number =>
  Object.hasOwn(APP_TOOLS, name) ? 0 : name === 'store' ? 2 : Object.hasOwn(WEB_TOOLS, name) || Object.hasOwn(GITHUB_TOOLS, name) ? 3 : 1
export const toolPurpose = (name: string, description = ALL[name]?.about ?? '') => ({ name, description, source: toolSource(name) })

/** What the commands of a chat printed last, so that all of it can be read after the short form. */
const printed = new WeakMap<Map<string, string>, Map<string, string>>()
/** Limits the model doesn't need to know. `understand` checks them, and its sentence tells the model when one is hit. */
const LIMITS = new Set(['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'additionalProperties', '$schema'])
function lean(v: unknown, fields = false): unknown {
  if (Array.isArray(v)) return v.map((x) => lean(x))
  return typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v).filter(([k]) => fields || !LIMITS.has(k)).map(([k, x]) => [k, lean(x, k === 'properties' && !fields)])) : v
}
const schemaOf = (input: z.ZodType): Record<string, unknown> => lean(z.toJSONSchema(input, { io: 'input' })) as Record<string, unknown>
const wishFront = z.object({ wish: z.string().optional() })
const longTools = new Map<string, Record<string, unknown>>()
export const TOOL_LETTERS = 700

function deferred(name: string, description = ALL[name]?.about): Record<string, unknown> | null {
  const tool = ALL[name]
  if (!tool || FRONT.has(name) || tool.front) return null
  if (!longTools.has(name)) longTools.set(name, schemaOf(tool.input))
  const schema = longTools.get(name)!
  return JSON.stringify({ type: 'function', function: { name, description, parameters: schema } }).length > TOOL_LETTERS ? schema : null
}

/** A wish-only call is a request for instructions. Full calls remain valid. */
export function toolInstructions(name: string, raw: string, names: readonly string[], description?: string): string | null {
  if (!names.includes(name)) return null
  const schema = deferred(name, description)
  if (!schema) return null
  let value: unknown
  try { value = JSON.parse(raw || '{}') } catch { return null }
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key) => key !== 'wish')) return null
  if (!Object.hasOwn(value, 'wish') && ALL[name]!.input.safeParse(value).success) return null
  return `No action taken. To proceed call ${name} with the fields below.\n${description ?? ALL[name]!.about}\n${JSON.stringify(schema)}`
}

/** The tools as the model gets them, regardless of provider. */
export function described(names = Object.keys(TOOLS), words: Record<string, string> = {}): NonNullable<Extras['tools']> {
  return names.map((name) => {
    const tool = ALL[name]!, description = words[name] ?? tool.about, later = deferred(name, description)
    const front = tool.front ?? (later ? wishFront : undefined)
    const parameters = schemaOf(front ?? tool.input)
    // The fields that are told later have to pass, also where the engine lets a model write only what stands here.
    if (front) parameters['additionalProperties'] = true
    const purpose = description.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? description
    return { type: 'function', function: { name, description: later ? `${purpose.slice(0, 340)} Call with wish to get the fields.` : description, parameters } }
  })
}

/** Where the input wants a list, a number or a yes and a text came, the text becomes it. */
function untext(value: unknown, issues: readonly { code: string; path: PropertyKey[]; expected?: unknown }[]): unknown {
  let out = value
  for (const i of issues) {
    if (i.code !== 'invalid_type') continue
    const key = i.path.at(-1), holder = i.path.slice(0, -1).reduce<unknown>((o, k) => (o as Record<PropertyKey, unknown> | undefined)?.[k], out) as Record<PropertyKey, unknown> | undefined, said = key === undefined ? out : holder?.[key]
    if (typeof said !== 'string') continue
    const text = said.trim()
    const made = i.expected === 'array' ? text.split(key === 'words' ? /[,\n\s]+/ : /[,\n]+/).map((x) => x.trim()).filter(Boolean)
      : i.expected === 'number' && text && Number.isFinite(Number(text)) ? Number(text)
      : i.expected === 'boolean' && /^(true|yes|false|no)$/i.test(text) ? /^(true|yes)$/i.test(text) : said
    if (key === undefined) out = made
    else holder![key] = made
  }
  return out
}

/** A field under a name close to its own, such as model_name for name, gets its own one. So does the only field nobody knows, when only one is missing. */
function renamed(value: unknown, input: z.ZodType, issues: readonly { path: PropertyKey[] }[]): unknown {
  const known = input instanceof z.ZodObject ? Object.keys(input.shape) : []
  if (!known.length || !value || typeof value !== 'object' || Array.isArray(value)) return value
  const has = value as Record<string, unknown>, missing = known.filter((k) => has[k] === undefined && issues.some((i) => i.path.length === 1 && i.path[0] === k)), strange = Object.keys(has).filter((k) => !known.includes(k))
  if (!missing.length || !strange.length) return value
  const parts = (k: string): string[] => k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/), out = { ...has }
  for (const k of missing) {
    const near = strange.filter((s) => parts(s).includes(k.toLowerCase()) || parts(k).includes(s.toLowerCase())), one = near.length === 1 ? near[0]! : missing.length === 1 && strange.length === 1 ? strange[0]! : null
    if (one !== null && one in out) { out[k] = out[one]; delete out[one] }
  }
  return out
}

/** Reads what the model wrote as input. The sentence of a mistake goes back to it. */
export function understand(called: string, given: string, names = Object.keys(TOOLS)): { tool: Tool; input: never } {
  const { tool: name, input: raw } = current(called, given, names)
  // With a folder one tool reads everything. The other name still works, because the earlier part of a chat may show it.
  const tool = (names.includes(name) || (name === 'read_document' && names.includes('read_file'))) && Object.hasOwn(ALL, name) ? ALL[name]! : null
  if (!tool) throw new Error(`There is no tool called ${name}. You have: ${names.join(', ')}.`)
  let value: unknown
  try { value = JSON.parse(raw || '{}') } catch { throw new Error('The input of this call is not complete. If it was very long, do it in smaller parts.') }
  const mended = tool.mend ? tool.mend(value) : value
  const first = tool.input.safeParse(mended)
  let r = first
  if (!r.success) {
    // Small models write a list, a number or a yes as one text. A list of numbers takes two rounds.
    let again = first as { success: boolean; data?: unknown; error?: { issues: Parameters<typeof untext>[1] } }, what: unknown = renamed(structuredClone(mended), tool.input, first.error!.issues)
    if (what !== mended) again = tool.input.safeParse(what)
    for (let i = 0; i < 2 && !again.success; i++) { what = untext(what, again.error!.issues); again = tool.input.safeParse(what) }
    if (again.success) r = again as typeof first
  }
  if (!r.success) {
    // Whoever calls it without knowing it hears what it needs, and only then: nobody has to read it before every chat.
    const needs = `${name} ${tool.about}\nIts input: ${JSON.stringify((lean(z.toJSONSchema(tool.input, { io: 'input' })) as { properties?: unknown }).properties ?? {}).slice(0, 2_500)}`
    if (!raw || raw.trim() === '{}') throw new Error(`Not done yet. Call it again with its input.\n${needs}`)
    throw new Error(`The input is not right: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}.\n${needs}`)
  }
  return { tool, input: r.data as never }
}
