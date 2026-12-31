import { CONTROL_TOOLS } from '../control/tools.ts'
import { LOOKING } from './tools.ts'

/** The third equal call isn't run again, and after the fifth the answer ends. */
const AGAIN = 3, ENOUGH = 5
/** Reading again costs nothing, and the user may have changed the file meanwhile. Waiting is meant to be repeated, and keys and buttons do something new each time. */
const RUNS = new Set([...LOOKING, ...Object.keys(CONTROL_TOOLS).filter((t) => t !== 'look')])
/** These can bring something else a moment later without anything having been changed here. */
const MOVES = new Set([...RUNS, 'look', 'run_command', 'run_code', 'tasks', 'servers', 'see_side'])
const DONE = 'You already did this. Its result stands above. Answer the user now.'
const NOTE = (times: number): string => `\n[You made exactly this call ${times} times, and nothing changed in between, so the result is the same. Don't make it again. Use what you have, do something else, or tell the user what is missing.]`

/** Tools that only look or ask. Called again and again with other words and nothing new coming of it, the answer goes round in a circle. */
const CIRCLES = new Set(['search', 'read_page', 'about_this_app', 'ask_user', 'open_page', 'look_in_mine', 'old_chats', 'my_notes', 'connect_service', 'get_model', 'search_services'])
/** So many calls in a row that bring no line not seen before. */
const NOTHING_NEW = 4

interface Seen { ok: boolean; output: string; times: number; /** What had changed when it ran. */ at: number }

/**
 * Notices when a model does the same thing over and over. A call that worked isn't run a second time, and the third ends the answer.
 * For those that move only equal results count: whoever waits for something sees when it moves.
 */
export class Repeats {
  #seen = new Map<string, Seen>()
  #changes = 0
  /** The tool of the last calls, the lines it brought so far, and how often in a row nothing new. */
  #run = { tool: '', lines: new Set<string>(), stale: 0 }
  /** The most equal calls in a row without a change between them. */
  most = 0
  get stuck(): boolean { return this.most >= ENOUGH }

  /** What came out before, when this call would only bring the same again. */
  before(tool: string, input: string): { ok: boolean; output: string } | null {
    const s = this.#seen.get(keyOf(tool, input))
    if (!s || s.at !== this.#changes || RUNS.has(tool)) return null
    // A command in another folder is written with the folder behind its name.
    if (s.ok && !MOVES.has(tool.split(' ')[0]!)) {
      this.#count(s)
      if (s.times >= AGAIN) this.most = Math.max(this.most, ENOUGH)
      return { ok: true, output: DONE }
    }
    if (s.times < AGAIN - 1) return null
    this.#count(s)
    return { ok: s.ok, output: s.output + NOTE(s.times) }
  }
  /** Remembers a call that ran, and gives back a sentence for the model when it brings nothing new. `changes`: it did more than read. */
  ran(tool: string, input: string, ok: boolean, output: string, changes: boolean): string {
    this.#circle(tool, input, output)
    const key = keyOf(tool, input), s = this.#seen.get(key), same = !!s && s.ok === ok && steady(s.output) === steady(output)
    // A command that brings the same as last time changed nothing worth counting, or two of them could take turns for ever.
    if (changes && ok && !same) this.#changes++
    if (!same || s.at !== this.#changes) { this.#seen.set(key, { ok, output, times: 1, at: this.#changes }); return '' }
    s.output = output
    this.#count(s)
    return s.times >= AGAIN ? NOTE(s.times) : ''
  }
  /** What is new is told from the results, not the inputs: a search for other words that finds the same brings nothing. */
  #circle(tool: string, input: string, output: string): void {
    if (this.#run.tool !== tool) this.#run = { tool, lines: new Set(), stale: 0 }
    if (!CIRCLES.has(tool)) return
    // What was asked for stands in many answers ("nothing found for …") and is not news.
    let rest = steady(output)
    try { for (const v of Object.values(JSON.parse(input) as object).flat()) if (typeof v === 'string' && v.length > 2) rest = rest.replaceAll(v, '…') } catch { /* compared as it is */ }
    const lines = rest.split('\n').map((l) => l.trim()).filter(Boolean), fresh = lines.some((l) => !this.#run.lines.has(l))
    for (const l of lines) this.#run.lines.add(l)
    this.#run.stale = fresh ? 0 : this.#run.stale + 1
    if (this.#run.stale >= NOTHING_NEW) this.most = Math.max(this.most, ENOUGH)
  }
  #count(s: Seen): void { s.times++; this.most = Math.max(this.most, s.times) }
}

/** The same input in another order or with other spaces is the same input. */
function keyOf(tool: string, input: string): string {
  const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v)
  try { return `${tool} ${JSON.stringify(sorted(JSON.parse(input)))}` } catch { return `${tool} ${input.trim()}` }
}
/** How long something took, and the time of day, differ from run to run and say nothing. */
const steady = (output: string): string => output.replace(/\b\d+(?:[.,]\d+)?\s?(?:ms|s|sec|seconds?|min|minutes?)\b/gi, '#').replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\b/g, '#')
