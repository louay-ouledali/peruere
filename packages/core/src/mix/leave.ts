import { homedir } from 'node:os'
import type { AppEvent, Leaves } from '@app/shared'
import type { Turn } from '../engine/engine.ts'
import { GIVE_WORK, standing } from '../sessions/context.ts'
import { NO_KEY, withoutKeys } from './keys.ts'
import { Screen } from './screen.ts'
import { near, SAID, saidIn } from './words.ts'

/** The log the way the strong one gets it. It never sees the steps of the light one. When only words may leave, it sees no tool but its own. */
export function forStrong(all: AppEvent[], leaves: Leaves): AppEvent[] {
  const words = leaves === 'words', reports = new Set(words ? all.flatMap((e) => (e.type === 'research.changed' ? [e.messageId] : [])) : [])
  return standing(all).flatMap((e): AppEvent[] => {
    if (e.type === 'answer.step') {
      if (e.by === 'light' || e.piece) return []
      if (!words) return [e]
      const calls = e.calls.filter((c) => c.tool === GIVE_WORK)
      return calls.length ? [{ ...e, calls }] : []
    }
    // The tasks were written by whoever did the work, and may name what only that one saw.
    if (words && e.type === 'work.changed') return []
    // Names from the project stay here too.
    if (words && e.type === 'message.user' && (e.map || e.skills !== undefined)) { const { map: _, skills: _s, ...rest } = e; return [rest] }
    // A report is made of quotes.
    if (words && e.type === 'answer.done' && reports.has(e.messageId)) return [{ ...e, text: '(Here the user got a research report. It stays on their computer.)' }]
    if (words && e.type === 'session.begun' && !e.clean) return [{ ...e, text: `The notes about the earlier chat stay on the user's computer. If you need more than their words, ask them.${SAID}${saidIn(e.text).map((l) => `- ${l}`).join('\n')}` }]
    return [e]
  })
}

interface CustomsOptions { events: () => AppEvent[]; /** The whole text of a file in the chat. */ fileText: (id: string) => string; /** Texts that a model gets besides, such as the notes of a project. */ more: () => string[]; /** The folder of the session. */ folder?: string | null }
/** Looks at everything on its way to a model elsewhere, right before it goes. One for each answer. */
export class Customs {
  #words: boolean
  #screen = new Screen()
  #seen = 0
  #o: CustomsOptions
  constructor(leaves: Leaves, o: CustomsOptions) { this.#words = leaves === 'words'; this.#o = o; if (this.#words) for (const t of o.more()) this.#screen.keep(t) }

  clean(text: string): string { return this.turns([{ role: 'user', content: text }])[0]!.content }
  turns(turns: Turn[]): Turn[] {
    if (!this.#words) return withoutKeys(turns)
    this.#learn()
    const s = this.#screen
    return withoutKeys(turns.map(({ pictures: _, reasoning_content: __, ...t }) => (t.role === 'system' ? t : { ...t, content: near(s.clean(t.content), this.#o.folder ?? null, t.role === 'user' ? undefined : homedir()), ...(t.tool_calls ? { tool_calls: t.tool_calls.map((c) => ({ ...c, function: { ...c.function, arguments: inside(c.function.arguments, (x) => near(s.clean(x), this.#o.folder ?? null)) } })) } : {}) })))
  }
  /** What stands in the log since the last look. Messages the user went back from count too: their files are still here. */
  #learn(): void {
    const s = this.#screen, all = this.#o.events(), tools = new Map<string, string>()
    /** The file tool was called search once. The search of today is one of the web, and its calls hold no pattern. */
    const inFiles = (tool: string, input: string): boolean => tool === 'search_files' || tool === 'code' || (tool === 'search' && /"pattern"\s*:/.test(input))
    for (const e of all) if (e.type === 'answer.step') for (const c of e.calls) tools.set(c.callId, inFiles(c.tool, c.input) ? 'search_files' : c.tool)
    for (const e of all) {
      if (e.seq <= this.#seen) continue
      this.#seen = e.seq
      if (e.type === 'message.user') { s.free(e.text); for (const f of e.files ?? []) { s.name(f.name); s.keep(this.#o.fileText(f.id)) } }
      else if (e.type === 'message.added') s.free(e.text)
      else if (e.type === 'session.begun') for (const l of [...saidIn(e.text), ...(e.rules ?? [])]) s.free(l)
      else if (e.type === 'answer.step') for (const c of e.calls) {
        const input = parse(c.input)
        if (c.tool === GIVE_WORK) { walk(input, (v) => s.free(v)); continue }
        walk(input, (v, key) => { if (key === 'path') s.name(v); else if (key !== 'pattern' && key !== 'files') s.keep(v) })
      } else if (e.type === 'tool.done') {
        const tool = tools.get(e.callId)
        if (tool === GIVE_WORK) continue
        if (tool === 'list_files') { s.name(e.output); continue }
        if (tool === 'search_files') { for (const line of e.output.split('\n')) { const m = /^(.+?):(\d+): (.*)$/.exec(line); if (m) { s.name(m[1]!); s.keep(m[3]!) } else s.keep(line) } continue }
        s.keep(e.output)
      } else if (e.type === 'project.taken') { s.name(e.path); for (const n of e.also ?? []) s.name(n) }
      else if (e.type === 'answer.changed') for (const f of e.files) s.name(f.path)
    }
  }
}
function parse(input: string): unknown { try { return JSON.parse(input) as unknown } catch { return input } }
function walk(v: unknown, on: (text: string, key: string) => void, key = ''): void {
  if (typeof v === 'string') on(v, key)
  else if (Array.isArray(v)) for (const x of v) walk(x, on, key)
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, on, k)
}
function inside(input: string, clean: (t: string) => string): string {
  const deep = (v: unknown): unknown => (typeof v === 'string' ? clean(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v)
  try { return JSON.stringify(deep(JSON.parse(input))) } catch { return clean(input) }
}
/** Something was left out of what the strong one wrote or read. In a file it would take the place of the real thing. */
export function gapIn(input: string): string | null {
  return input.includes(NO_KEY) ? 'A key was left out here, so this was not done: it would take the place of the real one. Leave that part of the file as it is. If a key has to be put in, the user does it themselves.' : null
}
