import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import type { PlanField, PlanTask, PlanText } from '@app/shared'
import { open, save, type TextFile } from '../agent/files.ts'
import { SKIPPED, type Place } from '../agent/place.ts'
import { smallText } from '../util/small.ts'
import { readTasks } from './read.ts'
import { addTask, keepEnds, moveTask, renameTask, setField, tick } from './write.ts'

const NAME = /\.(md|markdown)$/i, LARGEST = 1e6, MOST = 500, MOST_SEEN = 20_000
const markOf = (f: TextFile): string => createHash('sha256').update(`${f.encoding}\n${f.text}`).digest('hex').slice(0, 32)

/** Files of a folder, the nearest first. Links, packages and hidden folders are not followed. */
export async function filesOf(place: Place, wanted: (name: string) => boolean = () => true, most = MOST): Promise<string[]> {
  const found: string[] = [], queue = [place.root]
  // The nearest folders come first, so that a limit cuts off what lies deepest.
  for (let seen = 0; queue.length && found.length < most && seen < MOST_SEEN;) {
    const at = queue.shift()!, entries = await readdir(at, { withFileTypes: true }).catch(() => [])
    seen += entries.length
    for (const e of entries) {
      if (e.isDirectory()) { if (!SKIPPED.has(e.name) && !e.name.startsWith('.')) queue.push(path.join(at, e.name)) } else if (e.isFile() && wanted(e.name)) found.push(path.relative(place.root, path.join(at, e.name)).replaceAll('\\', '/'))
    }
  }
  return found.slice(0, most)
}
/** What the files of a task take, in tokens. null when nobody can say. A file that isn't there yet takes nothing. */
export function sizeOf(place: Place, task: Pick<PlanTask, 'files' | 'who'>): number | null {
  // Whoever sends the light one to a task without files knows what they do.
  if (!task.files.length) return task.who === 'light' ? 0 : null
  let bytes = 0
  for (const f of task.files) {
    const s = place.look(f)
    if (!s.inside || s.secret || s.git || s.app || /[*?]/.test(f)) return null
    try { const is = statSync(s.full); if (!is.isFile()) return null; bytes += is.size } catch { /* not there yet */ }
  }
  return Math.ceil(bytes / 3)
}
/** The scripts of the folder's package.json. */
export function scriptsOf(place: Place): Record<string, string> {
  try { const { scripts } = JSON.parse(smallText(path.join(place.root, 'package.json'))) as { scripts?: Record<string, unknown> }; return Object.fromEntries(Object.entries(scripts ?? {}).filter((s): s is [string, string] => typeof s[1] === 'string')) } catch { return {} }
}
/** The Markdown files of a folder, those in `plans` first. */
export async function plansIn(place: Place): Promise<string[]> {
  const first = (f: string): number => (/^plans\//i.test(f) ? 0 : 1)
  return (await filesOf(place, (n) => NAME.test(n))).sort((a, b) => first(a) - first(b) || a.split('/').length - b.split('/').length || a.localeCompare(b))
}

function find(place: Place, name: string): { full: string; shown: string } {
  const s = place.look(name)
  if (!s.inside || s.secret || s.git || s.app || !NAME.test(s.full)) throw new Error('Only Markdown files of this folder can be opened here.')
  return s
}
function load(place: Place, name: string): { full: string; file: TextFile; plan: PlanText }
function load(place: Place, name: string, known: string | undefined): { full: string; file: TextFile; plan: PlanText } | null
function load(place: Place, name: string, known?: string): { full: string; file: TextFile; plan: PlanText } | null {
  const { full, shown } = find(place, name)
  let size = 0
  try { size = statSync(full).size } catch { throw new Error('This file is no longer there.') }
  if (size > LARGEST) throw new Error('This file is too large to be shown here.')
  const file = open(full), mark = markOf(file)
  if (mark === known) return null
  return { full, file, plan: { path: shown, text: file.text, mark, tasks: readTasks(file.text).tasks } }
}
export function readPlan(place: Place, name: string, known?: string): PlanText | null { return load(place, name, known)?.plan ?? null }

function put(place: Place, name: string, full: string, file: TextFile, text: string): PlanText { if (text !== file.text) save(full, { ...file, text }); return load(place, name).plan }
export function tickPlan(place: Place, name: string, mark: string, line: number, done: boolean): PlanText {
  const { full, file, plan } = load(place, name)
  // The line could be another one by now.
  if (plan.mark !== mark) throw new Error('The file has just changed. Look again, then tick it.')
  return put(place, name, full, file, tick(file.text, line, done))
}
export function savePlan(place: Place, name: string, mark: string, text: string): { saved: PlanText } | { clash: PlanText } {
  const { full, file, plan } = load(place, name)
  return plan.mark === mark ? { saved: put(place, name, full, file, keepEnds(file.text, text)) } : { clash: plan }
}
export function setPlanField(place: Place, name: string, mark: string, line: number, field: PlanField, value: string): PlanText {
  const { full, file, plan } = load(place, name)
  if (plan.mark !== mark) throw new Error('The file has just changed. Look again first.')
  const task = readTasks(file.text).tasks.find((t) => t.line === line)
  if (!task) throw new Error('This task is no longer there.')
  return put(place, name, full, file, setField(file.text, task, field, value))
}
/** One change of the tasks themselves. `n` and `to` are places, from 1. */
export function changePlan(place: Place, name: string, mark: string, c: { do: 'add'; title: string } | { do: 'words'; n: number; title: string } | { do: 'move'; n: number; to: number }): PlanText {
  const { full, file, plan } = load(place, name)
  if (plan.mark !== mark) throw new Error('The file has just changed. Look again first.')
  return put(place, name, full, file, c.do === 'add' ? addTask(file.text, c.title) : c.do === 'words' ? renameTask(file.text, c.n, c.title) : moveTask(file.text, c.n, c.to))
}
/** Words that Windows keeps for itself. */
const TAKEN = /^(con|prn|aux|nul|com\d|lpt\d)$/i
export function insertPlan(place: Place, name: string, text: string): PlanText {
  if (!text.trim()) throw new Error('This plan is empty.')
  if (Buffer.byteLength(text) > LARGEST) throw new Error('This file is too large for a plan.')
  if (text.includes('\0')) throw new Error('This is not a text file.')
  const plain = name.replace(NAME, '').normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).toLowerCase(), base = !plain || TAKEN.test(plain) ? 'plan' : plain
  for (let n = 1; n < 1_000; n++) {
    const { full, shown } = find(place, `plans/${base}${n > 1 ? `-${n}` : ''}.md`)
    if (existsSync(full)) continue
    mkdirSync(path.dirname(full), { recursive: true })
    // Somebody could have made it in between. Then the next name is tried.
    try { writeFileSync(full, text, { flag: 'wx' }) } catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue; throw e }
    return load(place, shown).plan
  }
  throw new Error('There are too many plans with this name.')
}
