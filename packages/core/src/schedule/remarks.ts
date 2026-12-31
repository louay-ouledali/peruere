import { watch, type FSWatcher } from 'node:fs'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Remark } from '@app/shared'
import { decode, walk } from '../agent/files.ts'
import { isSecret, SKIPPED } from '../agent/place.ts'
import { gitText } from '../team/git.ts'
import { message } from '../util/text.ts'

const LARGEST = 500_000, LONGEST = 2_000, MOST = 20
/** More files than this at once were not written by hand. */
const AT_ONCE = 20
const CODE = new Set('astro bat c cc clj cljs cmake cmd cpp cs css cxx dart erl ex exs fs glsl go gql graphql gradle h hh hpp hrl hs html java jl js jsx kt kts less lua m mjs cjs mm ml mts cts nim php pl pm proto ps1 psm1 py pyi r rb rs sass scala scss sh sql svelte swift tf toml ts tsx vb vue wgsl yaml yml zig zsh bash fish'.split(' '))
/** A comment at the end of a line, or one that is the whole line. The sign has to stand alone, so an address such as https://a.b is none. */
const JOB = /(?:^|\s)(?:\/\/+|#+|--|\/\*+|<!--|\{\/\*|(?<=^\s*)(?:\*|;+|%+))\s*((?:.*[^\w])?)AI!\s*(?:\*\/\}?|-->)?\s*$/
const LINE = /^\s*(?:\/\/+|#+(?=\s)|--+|\/\*+|\*|<!--|\{\/\*|;+|%+)\s*(.*?)\s*$/

/** The comments that end in AI!, with the lines of the same comment above them. */
export function jobsIn(text: string): Omit<Remark, 'path'>[] {
  const lines = text.split(/\r\n|\r|\n/), out: Omit<Remark, 'path'>[] = []
  lines.forEach((l, i) => {
    if (!l.includes('AI!') || l.length > LONGEST) return
    const m = JOB.exec(l)
    if (!m) return
    const words = [m[1]!.trim()]
    // Only when the line holds nothing else, the ones above it belong to it.
    if (LINE.test(l)) for (let k = i - 1; k >= 0; k--) {
      const above = LINE.exec(lines[k]!)?.[1]
      if (!above || above.includes('AI!') || /\*\/\}?$|-->$|^\/$/.test(above) || above.length + words.join(' ').length > LONGEST) break
      words.unshift(above)
    }
    const said = words.join(' ').trim()
    if (said) out.push({ line: i + 1, text: said })
  })
  return out
}

/**
 * Hears which files of a project are saved, and finds the new comments in them that end in AI!. Only what the user writes while the app is open counts:
 * not what was there before, not what came with Git or with many files at once, and not what was written while a session worked in the folder, because
 * words of a model must never begin a job.
 */
export class Remarks {
  readonly folder: string
  #working: () => boolean
  #watch: FSWatcher | null = null
  /** The files that changed, and whether a session worked at that moment. */
  #changed = new Map<string, boolean>()
  /** What stands in each file already, and how often. */
  #seen = new Map<string, Map<string, number>>()
  /** Something was not heard, so everything is looked at once more, and none of it counts. */
  #lost = false
  #ready: Promise<void>
  #closed = false
  constructor(folder: string, working: () => boolean) { this.folder = folder; this.#working = working; this.#listen(); this.#ready = this.#all() }

  /** Everything that is there already. What is saved meanwhile is still heard. */
  async #all(): Promise<void> {
    this.#lost = false; this.#changed.clear()
    for (const f of (await walk(this.folder)).files) { if (this.#closed) return; if (counts(f)) await this.#look(f) }
  }

  #listen(): void {
    try {
      this.#watch = watch(this.folder, { recursive: true }, (_, name) => { if (name) this.heard(String(name)); else this.#lost = true })
      this.#watch.on('error', () => { this.#watch?.close(); this.#watch = null; this.#lost = true })
    } catch { this.#watch = null }
  }
  /** Also for the tests. */
  heard(name: string): void {
    const n = name.replaceAll('\\', '/')
    if (counts(n)) this.#changed.set(n, this.#changed.get(n) === true || this.#working())
  }
  /** The new ones since the last time. */
  async take(): Promise<Remark[]> {
    if (!this.#watch) { this.#listen(); if (!this.#watch) return []; this.#lost = true }
    if (this.#lost) { this.#ready = this.#all(); await this.#ready; return [] }
    await this.#ready
    const changed = [...this.#changed], out: Remark[] = []
    this.#changed.clear()
    for (const [name, during] of changed) {
      const fresh = await this.#look(name)
      if (!fresh.length || during || changed.length > AT_ONCE || this.#working()) continue
      // What came with a commit was written by somebody else, or long ago.
      const full = path.join(this.folder, name), old = await gitText(path.dirname(full), ['cat-file', 'blob', `HEAD:./${path.basename(full)}`], LARGEST * 2), there = new Set(old ? jobsIn(old).map((j) => j.text) : [])
      out.push(...fresh.filter((j) => !there.has(j.text)).map((j) => ({ path: name, ...j })))
    }
    return this.#closed ? [] : out.slice(0, MOST)
  }
  /** Writes down what stands in a file now, and gives back what is new in it. */
  async #look(name: string): Promise<Omit<Remark, 'path'>[]> {
    const full = path.join(this.folder, name)
    let jobs: Omit<Remark, 'path'>[] = []
    try {
      const is = await lstat(full)
      if (is.isFile() && is.size <= LARGEST) { const data = await readFile(full); if (data.includes('AI!')) jobs = jobsIn(decode(data)?.text ?? '') }
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('comments:', message(e)) }
    const before = this.#seen.get(name), now = new Map<string, number>()
    for (const j of jobs) now.set(j.text, (now.get(j.text) ?? 0) + 1)
    if (now.size) this.#seen.set(name, now); else this.#seen.delete(name)
    return jobs.filter((j) => now.get(j.text)! > (before?.get(j.text) ?? 0))
  }
  close(): void { this.#closed = true; this.#watch?.close(); this.#watch = null }
}
/** Code that somebody writes by hand, and no file that may hold a key. */
export const counts = (name: string): boolean => CODE.has(path.extname(name).slice(1).toLowerCase()) && !name.split('/').some((p) => SKIPPED.has(p)) && !isSecret(name)
