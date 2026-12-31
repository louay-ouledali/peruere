import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'

/** Together at most. The oldest go first. */
const MOST_BYTES = 1e9
const MOST_FILES = 12
/** Shorter starts are read again faster than it is worth keeping them. */
export const WORTH_TOKENS = 300
/** Reading has to take at least this long before it is worth a file of a few hundred megabytes. Every new chat reads the start, so a second is enough. */
export const WORTH_MS = 1_000

/**
 * What the engine knows after reading the instructions and the list of tools, kept on the disk. They are the same for every
 * session of a kind, and a model that shares card and RAM needs up to 20 seconds to read them. Loading them back takes under one.
 * Nothing of a conversation is ever in these files: they end before the first message of the user.
 */
export class Prepared {
  readonly folder: string
  constructor(folder: string) { this.folder = folder }

  /** The name holds everything the state depends on, so a changed model, setting or sentence never meets an old file. */
  name(model: { path: string; bytes: number }[], settings: string[], tokens: number[]): string {
    const files = model.map((f) => { let at = 0; try { at = statSync(f.path).mtimeMs } catch { /* the engine will say so */ } return [f.path, f.bytes, at] })
    return `${createHash('sha256').update(JSON.stringify([files, settings, tokens])).digest('hex').slice(0, 40)}.bin`
  }
  has(name: string): boolean { return existsSync(join(this.folder, name)) }
  open(): string { mkdirSync(this.folder, { recursive: true }); return this.folder }
  forget(name: string): void { rmSync(join(this.folder, name), { force: true }) }
  /** Marks a file as used just now, and clears away what is old. */
  used(name: string): void {
    try {
      const now = new Date()
      utimesSync(join(this.folder, name), now, now)
      const all = readdirSync(this.folder).filter((f) => /^[0-9a-f]{40}\.bin$/.test(f)).map((f) => ({ f, ...pick(join(this.folder, f)) })).sort((a, b) => b.at - a.at)
      let bytes = 0
      for (const [i, x] of all.entries()) { bytes += x.bytes; if (x.f !== name && (i >= MOST_FILES || bytes > MOST_BYTES)) this.forget(x.f) }
    } catch { /* a full or busy disk costs only the time saved */ }
  }
}
const pick = (file: string): { bytes: number; at: number } => { const s = statSync(file); return { bytes: s.size, at: s.mtimeMs } }

/** The tokens two versions of a request share at their start, without the last two: the border to the next word may be cut differently. */
export function sharedStart(a: number[], b: number[]): number[] {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return a.slice(0, Math.max(0, n - 2))
}
