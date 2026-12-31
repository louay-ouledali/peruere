import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { Skill } from '@app/shared'
import { show } from './files.ts'
import { define, type Tool } from './tool.ts'

/** So many are named to a model. */
const MOST = 20, LARGEST = 100_000, FOLDERS = ['.agents/skills', '.claude/skills']
type State = Record<string, string | false>
interface Found extends Skill { file: string; text: string }

const line = (t: string, most: number): string => t.replace(/^["']|["']$/g, '').replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, most)
/** The name and the line that says when it fits, from the block at the top. */
export function headOf(text: string): { name: string; about: string } {
  const block = /^\ufeff?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '', all = block.split(/\r?\n/)
  const of = (key: string): string => {
    const i = all.findIndex((l) => l.startsWith(`${key}:`)), first = i < 0 ? '' : all[i]!.slice(key.length + 1).trim()
    // Longer ones stand below, further in.
    if (!/^[>|][+-]?$/.test(first)) return first
    const below = all.slice(i + 1), end = below.findIndex((l) => /^\S/.test(l))
    return below.slice(0, end < 0 ? undefined : end).map((l) => l.trim()).join(' ')
  }
  return { name: line(of('name'), 60), about: line(of('description'), 200) }
}

/** Skills of a project and of the app. A project's skill is off until the user has seen its text, and off again when the text changes. It never changes what is allowed. */
export class Skills {
  #own: string
  #o: { read: () => unknown; write: (s: State) => void }
  constructor(own: string, o: { read: () => unknown; write: (s: State) => void }) { this.#own = own; this.#o = o }
  #state(): State { return (this.#o.read() as State | null) ?? {} }

  #in(folder: string, from: Skill['from'], state: State): Found[] {
    let top: string, names: string[]
    try { top = realpathSync.native(folder); names = readdirSync(top).slice(0, 200).sort() } catch { return [] }
    return names.flatMap((n): Found[] => {
      const file = path.join(top, n, 'SKILL.md')
      try {
        // A link could lead to any file of the user.
        if (!lstatSync(path.join(top, n)).isDirectory()) return []
        const is = lstatSync(file)
        if (!is.isFile() || is.size > LARGEST) return []
        const text = readFileSync(file, 'utf8'), { name, about } = headOf(text), id = n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60), mark = createHash('sha256').update(text).digest('hex').slice(0, 32)
        return id && about ? [{ id, name: name || n.slice(0, 60), about, from, file, text, mark, on: from === 'project' ? state[file] === mark : state[file] !== false }] : []
      } catch { return [] }
    })
  }
  #all(root: string | null): Found[] {
    const state = this.#state(), had = new Set<string>()
    // The app's own come first, so a project can't take the name of one the user trusts.
    return [...this.#in(this.#own, 'app', state), ...(root ? FOLDERS.flatMap((f) => (this.#inside(root, f) ? this.#in(path.join(root, f), 'project', state) : [])) : [])].filter((s) => !had.has(s.id) && had.add(s.id))
  }
  #inside(root: string, folder: string): boolean { try { return realpathSync.native(path.join(root, folder)).startsWith(realpathSync.native(root) + path.sep) } catch { return false } }
  list(root: string | null): Skill[] { return this.#all(root).map(({ file: _, text: _t, ...s }) => s) }
  read(root: string | null, id: string, from: Skill['from']): { text: string; mark: string } { const s = this.#find(root, id, from); return { text: s.text, mark: s.mark } }
  #find(root: string | null, id: string, from: Skill['from']): Found { const s = this.#all(root).find((x) => x.id === id && x.from === from); if (!s) throw new Error('This skill is no longer there.'); return s }
  set(root: string | null, id: string, from: Skill['from'], on: boolean, mark: string): void {
    const s = this.#find(root, id, from), { [s.file]: _, ...rest } = this.#state()
    if (on && s.mark !== mark) throw new Error('Its text has just changed. Read it again first.')
    this.#o.write(on ? (from === 'project' ? { ...rest, [s.file]: mark } : rest) : { ...rest, [s.file]: false })
  }

  /** What the model knows of all that are on. */
  told(root: string): string {
    const on = this.#all(root).filter((s) => s.on).slice(0, MOST)
    return on.length ? `Skills, each a guide for one kind of task. When one fits, read it first, with read_file and the path in front of it:\n${on.map((s) => `skill:${s.id} ${s.about}`).join('\n')}` : ''
  }
  /** Reads one that is on, in place of a file. null: the call means a file. */
  tool(root: string, name: string, input: string): { tool: Tool; input: never } | null {
    if (name !== 'read_file') return null
    let i: { path?: unknown; from?: unknown; lines?: unknown }
    try { i = JSON.parse(input) as typeof i } catch { return null }
    const id = typeof i?.path === 'string' ? /^skill:([a-z0-9-]{1,60})$/.exec(i.path)?.[1] : undefined
    if (!id) return null
    const from = typeof i.from === 'number' && i.from >= 1 ? Math.floor(i.from) : 1, lines = typeof i.lines === 'number' && i.lines >= 1 ? Math.min(2_000, Math.floor(i.lines)) : 400
    return {
      input: {} as never,
      tool: define({
        about: '', free: true, input: z.object({}), wish: () => ({}), line: () => `Read the skill ${id}`,
        run: async (_, d) => {
          const s = this.#all(root).find((x) => x.id === id && x.on)
          if (!s) throw new Error('There is no such skill, or the user has not turned it on.')
          return `${show(s.text, from, lines, d.max)}${s.from === 'project' ? `\n(Other files it names lie in ${path.relative(realpathSync.native(root), path.dirname(s.file)).replaceAll('\\', '/')}.)` : ''}`
        },
      }),
    }
  }
}
